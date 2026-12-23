<?php

declare(strict_types=1);

namespace App\Services\Counter;

use App\Models\CampaignUser;
use App\Services\Auth\Access;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class Branches
{
    public function __construct(private BranchPin $pins)
    {
    }

    public function lookup(CampaignUser $actor, string $id, bool $lock = false): object
    {
        $query = DB::table('outlets')->where('id', $id)->where('archived', 0);
        if ($actor->role !== 'admin') {
            $membership = DB::table('memberships')->where(['user_id' => $actor->id,'outlet_id' => $id]);
            if ($actor->role !== 'partner' || !($lock ? $membership->sharedLock() : $membership)->first()) {
                Access::reject(404, 'not_found', 'Branch not found.');
            }
        }
        return ($lock ? $query->lockForUpdate() : $query)->first()
            ?? Access::reject(404, 'not_found', 'Branch not found.');
    }

    public function managed(CampaignUser $actor, bool $summary = false): array
    {
        $query = DB::table('outlets as o')->join('partners as p', 'p.id', '=', 'o.partner_id')
            ->where('o.archived', 0)->where('p.archived', 0)
            ->select(['o.id','o.name','o.address','o.code','p.name as partner_name']);
        if (!$summary) {
            $query->addSelect(['o.partner_id','o.opens_at','o.closes_at','o.active','o.phone','o.phone_verified',
                'o.latitude','o.longitude','o.revision'])->selectRaw('o.pin_hash IS NOT NULL AS pin_configured');
        }
        if ($actor->role === 'partner' || $summary) {
            $query->join('memberships as m', 'm.outlet_id', '=', 'o.id')->where('m.user_id', $actor->id);
            if (!$summary) {
                $query->addSelect('m.manages_business');
            }
        }
        return $query->orderBy('p.name')->orderBy('o.name')->get()->all();
    }

    private function allocate(callable $write): string
    {
        $occupied = DB::table('outlets')->whereRaw("code REGEXP '^(BR-)?[0-9]{4}$'")
            ->pluck('code')->mapWithKeys(fn ($code) => ['BR-'.substr($code, -4) => true]);
        $start = random_int(0, 9999);
        for ($n = 0; $n < 10000; $n++) {
            $code = sprintf('BR-%04d', ($start + $n) % 10000);
            if ($occupied->has($code)) {
                continue;
            }
            try {
                $write($code);
                return $code;
            } catch (UniqueConstraintViolationException $error) {
                if (!str_contains($error->getMessage(), 'code')) {
                    throw $error;
                }
            }
        }
        Access::reject(409, 'codes_full', 'All four-digit branch codes are assigned.');
    }

    public function add(string $partner, array $data, bool $active = true): array
    {
        $id = (string)Str::uuid();
        $pin = isset($data['pin']) ? $this->pins->encode($data['pin']) : null;
        $code = $this->allocate(fn ($code) => DB::table('outlets')->insert([
            'id' => $id,'partner_id' => $partner,'code' => $code,'active' => $active,'pin_hash' => $pin,
            'name' => $data['name'],'address' => $data['address'],'admin_name' => $data['admin_name'] ?? '',
            'admin_email' => $data['admin_email'] ?? '', 'admin_phone' => $data['admin_phone'] ?? '',
        ]));
        $campaigns = $active && ($data['publish'] ?? 'yes') === 'yes' ? $this->includeInCampaigns($id) : 0;
        return compact('id', 'code', 'campaigns');
    }

    private function includeInCampaigns(string $id): int
    {
        $campaigns = DB::table('campaigns')->whereIn('state', ['active','scheduled'])
            ->whereRaw('ends_at>UTC_TIMESTAMP(3)')->orderBy('id')->lockForUpdate()->pluck('id');
        foreach ($campaigns as $campaign) {
            if (DB::table('campaign_outlets')->insertOrIgnore(['campaign_id' => $campaign,'outlet_id' => $id])) {
                DB::table('campaigns')->where('id', $campaign)->increment('revision', 1, ['updated_at' => DB::raw('UTC_TIMESTAMP(3)')]);
            }
            DB::statement("INSERT IGNORE INTO voucher_outlets(voucher_id,outlet_id)
                SELECT id,? FROM vouchers WHERE campaign_id=? AND state='available' AND expires_at>UTC_TIMESTAMP(3)", [$id,$campaign]);
        }
        return $campaigns->count();
    }

    public function publish(string $actor, string $id): array
    {
        return DB::transaction(function () use ($actor, $id) {
            $branch = DB::table('outlets')->where(['id' => $id,'active' => 1,'archived' => 0])->lockForUpdate()->first()
                ?? Access::reject(409, 'inactive', 'Activate this branch first.');
            $code = $branch->code;
            if (preg_match('/^(?:[0-9]{4}|BR-[0-9A-F]{12})$/iD', $code)) {
                $write = fn ($value) => DB::table('outlets')->where('id', $id)->update(['code' => $value]);
                if (strlen($code) === 4 && !DB::table('outlets')->where('code', 'BR-'.$code)->exists()) {
                    $code = 'BR-'.$code;
                    $write($code);
                } else {
                    $code = $this->allocate($write);
                }
                Access::audit($actor, 'branch.short_code', $id, ['previous' => $branch->code]);
            }
            $campaigns = $this->includeInCampaigns($id);
            Access::audit($actor, 'branch.published', $id, compact('campaigns'));
            return compact('code', 'campaigns');
        }, 3);
    }
}
