<?php

declare(strict_types=1);

namespace App\Services\Campaigns;

use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

final class Catalog
{
    public static function dates(array $data): array
    {
        foreach (['starts_at','ends_at','created_at','updated_at','expires_at'] as $key) {
            if (isset($data[$key])) {
                $data[$key] = CarbonImmutable::parse($data[$key], 'UTC')->toISOString(false);
            }
        }
        return $data;
    }

    public function admin(string $section, array $params): array
    {
        [$source, $fields, $priority] = match ($section) {
            'partners' => [
                DB::table('partners as p')->leftJoin('outlets as o', function ($join) {
                    $join->on('p.id', '=', 'o.partner_id')->where('o.archived', 0);
                })->where('p.archived', 0)->groupBy('p.id')
                    ->selectRaw('p.id,p.name,p.created_at,COUNT(o.id) AS branches,COALESCE(SUM(o.active),0) AS active'),
                ['name'], null,
            ],
            'campaigns' => [
                DB::table('campaigns')->select('id', 'name', 'offer', 'state', 'percent_bps', 'face_poisha', 'starts_at', 'ends_at', 'validity_days', 'created_at'),
                ['name','offer'], 'active',
            ],
            'requests' => [
                DB::table('invoice_requests')->select('id', 'invoice_number', 'customer_name', 'email_key', 'state', 'reason', 'created_at'),
                ['invoice_number','customer_name','email_key','reason'], 'pending_review',
            ],
            'vouchers' => [
                DB::table('vouchers as v')->join('users as u', 'u.id', '=', 'v.user_id')
                    ->join('campaigns as c', 'c.id', '=', 'v.campaign_id')->join('invoice_requests as i', 'i.id', '=', 'v.request_id')
                    ->selectRaw("v.id,v.code,v.offer,v.percent_bps,v.source,v.face_poisha,v.created_at,v.expires_at,v.terms,
                        c.name AS campaign,u.email,u.name,i.invoice_number,
                        IF(v.state='available' AND v.expires_at<=UTC_TIMESTAMP(3),'expired',v.state) AS state"),
                ['email','name','invoice_number','code','campaign'], 'available',
            ],
        };
        $query = DB::query()->fromSub($source, 'entries');
        if (isset($params['page'])) {
            if (($params['q'] ?? '') !== '') {
                $query->where(function ($part) use ($fields, $params) {
                    foreach (['id', ...$fields] as $field) {
                        $part->orWhereRaw("LOCATE(LOWER(?), LOWER($field)) > 0", [$params['q']]);
                    }
                });
            }
            if ($priority && !empty($params['status'])) {
                $query->where('state', $params['status']);
            }
            $total = $query->count();
            $current = min((int)$params['page'], max(1, (int)ceil($total / 10)));
            $query->forPage($current, 10);
        } else {
            $query->limit(200);
        }
        if ($priority) {
            $query->orderByRaw('(state = ?) DESC', [$priority]);
        }
        $items = $query->orderByDesc('created_at')
            ->orderByDesc('id')->get()->map(fn ($item) => self::dates((array)$item))->all();
        return isset($current) ? compact('items', 'total', 'current') : $items;
    }

    public static function posCode(int $number): string
    {
        return 'HC-'.str_pad(strtoupper(base_convert((string)$number, 10, 36)), 4, '0', STR_PAD_LEFT);
    }

    public function owned(string $userId): array
    {
        $vouchers = DB::table('vouchers as v')->join('campaigns as c', 'c.id', '=', 'v.campaign_id')
            ->join('invoice_requests as i', 'i.id', '=', 'v.request_id')
            ->where('v.user_id', $userId)->orderByDesc('v.created_at')
            ->selectRaw('v.*, c.description, c.banner_file IS NOT NULL AS has_banner, i.invoice_number')->get();
        $previous = "JSON_UNQUOTE(JSON_EXTRACT(a.detail,'$.previous'))";
        $alias = "SELECT $previous FROM audit_events a WHERE a.action='branch.short_code' AND a.entity_id=o.id";
        $branches = DB::table('voucher_outlets as vo')->join('outlets as o', 'o.id', '=', 'vo.outlet_id')
            ->join('partners as p', 'p.id', '=', 'o.partner_id')->whereIn('vo.voucher_id', $vouchers->pluck('id'))
            ->where(['o.active' => 1,'o.archived' => 0])->selectRaw("vo.voucher_id, o.id, o.code,
                ($alias ORDER BY CHAR_LENGTH($previous) DESC LIMIT 1) AS legacy_code,
                ($alias AND CHAR_LENGTH($previous)=4 LIMIT 1) AS numeric_code,
                o.name,o.address,o.opens_at,o.closes_at,o.latitude,o.longitude,p.name AS partner_name")
            ->get()->groupBy('voucher_id');
        return $vouchers->map(function ($voucher) use ($branches) {
            $voucher->pos_code = self::posCode($voucher->pos_number);
            $voucher->outlets = $branches->get($voucher->id, collect())->map(function ($branch) {
                unset($branch->voucher_id);
                return $branch;
            });
            return self::dates((array)$voucher);
        })->all();
    }
}
