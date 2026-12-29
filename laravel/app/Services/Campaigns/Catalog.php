<?php

declare(strict_types=1);

namespace App\Services\Campaigns;

use App\Services\Admin\AuditDetail;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

final class Catalog
{
    public static function dates(array $data): array
    {
        foreach (['starts_at','ends_at','created_at','paid_at','next_run','lease_until','started_at','finished_at','retry_at','updated_at','expires_at'] as $key) {
            if (isset($data[$key])) {
                $data[$key] = CarbonImmutable::parse($data[$key], 'UTC')->toISOString(false);
            }
        }
        return $data;
    }

    public function admin(string $section, array $params): array
    {
        [$source, $fields, $priority] = match ($section) {
            'customers' => [
                DB::table('users as u')->where('u.role', 'customer')->where('u.email', 'not like', 'removed:%')->select('u.id', 'u.name', 'u.email', 'u.created_at')
                    ->selectRaw("COALESCE(
                        (SELECT value FROM contacts WHERE user_id=u.id AND kind='phone' AND verified_at IS NOT NULL ORDER BY verified_at DESC LIMIT 1),
                        (SELECT i.phone_unverified FROM vouchers v JOIN invoice_requests i ON i.id=v.request_id
                         WHERE v.user_id=u.id AND i.phone_unverified<>'' ORDER BY v.created_at DESC LIMIT 1)) AS phone")
                    ->selectSub(DB::table('invoice_requests')->select('upmind_customer_id')->whereColumn('email_key', 'u.email')
                        ->whereNotNull('upmind_customer_id')->orderByDesc('created_at')->limit(1), 'upmind_customer_id')
                    ->selectSub(DB::table('vouchers')->selectRaw('COUNT(*)')->whereColumn('user_id', 'u.id')
                        ->where('state', 'available')->whereRaw('expires_at>UTC_TIMESTAMP(3)'), 'available')
                    ->selectSub(DB::table('vouchers')->selectRaw('COUNT(*)')->whereColumn('user_id', 'u.id')->where('state', 'redeemed'), 'redeemed')
                    ->selectSub(DB::table('redemptions as r')->join('vouchers as v', 'v.id', '=', 'r.voucher_id')
                        ->selectRaw('SUM(r.discount_poisha)')->whereColumn('v.user_id', 'u.id'), 'discount')
                    ->selectSub(DB::table('vouchers')->selectRaw('COUNT(*)')->whereColumn('user_id', 'u.id'), 'vouchers'),
                ['name', 'email', 'phone'], null,
            ],
            'audit' => [
                DB::table('audit_events as a')->leftJoin('users as u', 'u.id', '=', 'a.actor_id')
                    ->select('a.id', 'a.action', 'a.entity_id', 'a.created_at', 'a.detail', 'a.actor_id', 'u.name as actor', 'u.email as actor_email', 'u.role as actor_role'),
                ['actor', 'actor_id', 'actor_email', 'actor_role', 'action', 'entity_id'], null,
            ],
            'redemptions' => [
                DB::table('redemptions')->select('id', 'reference', 'bill_poisha', 'discount_poisha', 'created_at'),
                ['reference'], null,
            ],
            'deliveries' => [
                DB::table('delivery_outbox')->select('id', 'delivery_key', 'kind', 'state', 'attempts', 'next_run', 'last_error', 'created_at'),
                [], null,
            ],
            'receipts' => [
                DB::table('receipts as rc')->join('redemptions as r', 'r.id', '=', 'rc.redemption_id')
                    ->join('vouchers as v', 'v.id', '=', 'r.voucher_id')->join('partners as p', 'p.id', '=', 'r.partner_id')
                    ->join('outlets as o', 'o.id', '=', 'r.outlet_id')
                    ->selectRaw('rc.id,rc.redemption_id,rc.status,rc.review_reason,rc.created_at,r.reference,
                        v.face_poisha/100 AS face_bdt,r.bill_poisha/100 AS bill_bdt,r.discount_poisha/100 AS discount_bdt,
                        r.due_poisha/100 AS customer_paid_bdt,p.name AS partner,o.name AS branch'),
                ['reference', 'branch', 'partner'], 'submitted',
            ],
            'payouts' => [
                DB::table('payout_batches as b')->join('partners as p', 'p.id', '=', 'b.partner_id')
                    ->leftJoin('payment_proofs as pr', 'pr.batch_id', '=', 'b.id')->leftJoin('payout_items as i', 'i.batch_id', '=', 'b.id')
                    ->groupBy('b.id', 'b.partner_id', 'b.state', 'b.external_reference', 'b.method', 'b.paid_at', 'b.created_at', 'p.name', 'pr.transfer_date')
                    ->selectRaw('b.*,p.name AS partner,pr.transfer_date,COUNT(i.redemption_id) AS allocated_rows,
                        COALESCE(SUM(i.amount_poisha),0)/100 AS allocated_bdt'),
                ['partner', 'external_reference', 'method'], 'reserved',
            ],
            'partners' => [
                DB::table('partners as p')->leftJoin('outlets as o', function ($join) {
                    $join->on('p.id', '=', 'o.partner_id')->where('o.archived', 0);
                })->where('p.archived', 0)->groupBy('p.id', 'p.name', 'p.created_at')
                    ->selectRaw('p.id,p.name,p.created_at,COUNT(o.id) AS branches,COALESCE(SUM(o.active),0) AS active'),
                ['name'], null,
            ],
            'campaigns' => [
                DB::table('campaigns')->select('id', 'name', 'offer', 'state', 'percent_bps', 'face_poisha', 'starts_at', 'ends_at', 'validity_days', 'created_at'),
                ['name','offer'], 'active',
            ],
            'requests' => [
                DB::table('invoice_requests')->select('id', 'invoice_number', 'customer_name', 'email_key', 'phone_unverified', 'upmind_customer_id', 'paid_usd_cents', 'eligibility', 'state', 'reason', 'created_at')
                    ->selectSub(DB::table('vouchers')->select('id')->whereColumn('request_id', 'invoice_requests.id'), 'voucher_id')
                    ->selectSub(DB::table('vouchers')->select('code')->whereColumn('request_id', 'invoice_requests.id'), 'voucher_code'),
                ['invoice_number','customer_name','email_key','phone_unverified','reason','upmind_customer_id'], 'pending_review',
            ],
            'vouchers' => [
                DB::table('vouchers as v')->join('users as u', 'u.id', '=', 'v.user_id')
                    ->join('campaigns as c', 'c.id', '=', 'v.campaign_id')->join('invoice_requests as i', 'i.id', '=', 'v.request_id')
                    ->selectRaw("v.id,v.user_id,v.request_id,(SELECT r.id FROM redemptions r WHERE r.voucher_id=v.id) AS redemption_id,v.code,v.offer,v.percent_bps,v.source,v.face_poisha,v.created_at,v.expires_at,v.terms,
                        c.name AS campaign,u.email,u.name,i.invoice_number,i.upmind_customer_id,i.paid_usd_cents,
                        IF(v.state='available' AND v.expires_at<=UTC_TIMESTAMP(3),'expired',v.state) AS state"),
                ['email','name','invoice_number','code','campaign','upmind_customer_id'], 'available',
            ],
        };
        $query = DB::query()->fromSub($source, 'entries');
        if ($section === 'vouchers' && isset($params['customer'])) {
            $query->where('user_id', $params['customer']);
        }
        if (isset($params['page'])) {
            if (($params['q'] ?? '') !== '') {
                $query->where(function ($part) use ($fields, $params) {
                    foreach (['id', ...$fields] as $field) {
                        $part->orWhereRaw("LOCATE(LOWER(?), LOWER($field)) > 0", [$params['q']]);
                    }
                });
            }
            if ($priority && !empty($params['status'])) {
                $query->where($section === 'receipts' ? 'status' : 'state', $params['status']);
            }
            $total = $query->count();
            $current = min((int)$params['page'], max(1, (int)ceil($total / 10)));
            $query->forPage($current, 10);
        } else {
            $query->limit(200);
        }
        if ($section === 'payouts') {
            $query->orderByRaw("FIELD(state,'reserved','approved','paid','cancelled')");
        } elseif ($priority) {
            $query->orderByRaw($section === 'receipts' ? '(status = ?) DESC' : '(state = ?) DESC', [$priority]);
        }
        $items = $query->orderByDesc('created_at')
            ->orderByDesc('id')->get()->map(function ($item) use ($section) {
                if ($section === 'audit') {
                    $item->detail = AuditDetail::read($item->detail);
                }
                return self::dates((array) $item);
            })->all();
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
