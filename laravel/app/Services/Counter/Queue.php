<?php

declare(strict_types=1);

namespace App\Services\Counter;

use App\Models\CampaignUser;
use App\Services\Auth\Access;
use App\Services\Campaigns\Catalog;
use App\Services\Settlement;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

final class Queue
{
    private function scoped(CampaignUser $actor): Builder
    {
        $query = DB::table('redemption_intents as i')->join('vouchers as v', 'v.id', '=', 'i.voucher_id')
            ->join('invoice_requests as r', 'r.id', '=', 'v.request_id')->join('outlets as o', 'o.id', '=', 'i.outlet_id')
            ->leftJoin('contacts as c', 'c.id', '=', DB::raw("(SELECT ct.id FROM contacts ct WHERE ct.user_id=i.user_id
                AND ct.kind='phone' AND ct.verified_at IS NOT NULL ORDER BY ct.verified_at DESC,ct.id DESC LIMIT 1)"))
            ->selectRaw("i.id,i.bill_poisha,i.expires_at,v.face_poisha,v.percent_bps,
                COALESCE(c.value,NULLIF(r.phone_unverified,'')) as customer_phone,c.id IS NOT NULL AS phone_verified");
        if ($actor->role === 'partner') {
            return $query->join('memberships as m', 'm.outlet_id', '=', 'i.outlet_id')->where('m.user_id', $actor->id);
        }
        return $query->where('i.user_id', $actor->id);
    }

    public function status(CampaignUser $actor, string $id): array
    {
        $row = $this->scoped($actor)->where('i.id', $id)
            ->leftJoin('redemptions as rd', 'rd.intent_id', '=', 'i.id')->addSelect('rd.id as redemption_id', 'o.name as outlet_name')->first()
            ?? Access::reject(404, 'not_found', 'Confirmation not found.');
        return Catalog::dates((array)$row);
    }

    public function pending(CampaignUser $actor): array
    {
        $items = $this->scoped($actor)->join('users as u', 'u.id', '=', 'i.user_id')
            ->join('voucher_outlets as vo', 'vo.voucher_id', '=', 'v.id')->whereColumn('vo.outlet_id', 'o.id')
            ->whereColumn('i.terms_version', 'v.terms_version')->whereColumn('v.user_id', 'i.user_id')
            ->where(['o.active' => 1,'o.archived' => 0,'v.state' => 'available'])
            ->whereRaw('i.expires_at>UTC_TIMESTAMP(3) AND v.expires_at>UTC_TIMESTAMP(3)')
            ->addSelect(['i.outlet_id','u.name as customer_name','v.pos_number'])->orderBy('i.expires_at')->orderBy('i.id')
            ->get()->map(function ($row) {
                $row->discount = (new Settlement($row->bill_poisha, $row->face_poisha, $row->percent_bps))->partnerPayable;
                $row->pos_code = Catalog::posCode($row->pos_number);
                unset($row->pos_number,$row->face_poisha,$row->percent_bps);
                return Catalog::dates((array)$row);
            })->groupBy('outlet_id');
        $branches = DB::table('memberships as m')->join('outlets as o', 'o.id', '=', 'm.outlet_id')
            ->join('partners as p', 'p.id', '=', 'o.partner_id')
            ->where(['m.user_id' => $actor->id,'o.active' => 1,'o.archived' => 0,'p.archived' => 0])
            ->orderBy('p.name')->orderBy('o.name')->get(['o.id','o.name','p.name as partner_name']);
        foreach ($branches as $branch) {
            $branch->items = $items->get($branch->id, []);
        }
        return $branches->all();
    }

    public function history(CampaignUser $actor): array
    {
        $query = DB::table('redemptions as r')->join('outlets as o', 'o.id', '=', 'r.outlet_id');
        if ($actor->role === 'partner') {
            $query->join('memberships as m', 'm.outlet_id', '=', 'o.id')->where('m.user_id', $actor->id);
        } else {
            $query->where('r.user_id', $actor->id);
        }
        return $query->orderByDesc('r.created_at')->get(['r.*','o.name as outlet_name'])
            ->map(fn ($row) => Catalog::dates((array)$row))->all();
    }
}
