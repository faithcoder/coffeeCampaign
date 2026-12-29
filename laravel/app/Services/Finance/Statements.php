<?php

declare(strict_types=1);

namespace App\Services\Finance;

use App\Models\CampaignUser;
use App\Services\Auth\Access;
use Carbon\CarbonImmutable;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

final class Statements
{
    private const POS = "CONCAT('HC-',LPAD(CONV(v.pos_number,10,36),GREATEST(4,LENGTH(CONV(v.pos_number,10,36))),'0'))";
    private const ORDER = ['date' => 'r.created_at', 'partner' => 'p.name', 'bill' => 'r.bill_poisha', 'discount' => 'r.discount_poisha'];

    public function query(CampaignUser $actor, array $filters): Builder
    {
        $q = DB::table('redemptions as r')->join('outlets as o', 'o.id', '=', 'r.outlet_id')
            ->join('partners as p', 'p.id', '=', 'r.partner_id')->join('vouchers as v', 'v.id', '=', 'r.voucher_id')
            ->join('campaigns as c', 'c.id', '=', 'v.campaign_id')->join('invoice_requests as ir', 'ir.id', '=', 'v.request_id')
            ->join('settlement_entries as se', 'se.redemption_id', '=', 'r.id')
            ->leftJoin('payout_items as pi', 'pi.redemption_id', '=', 'r.id')->leftJoin('payout_batches as pb', 'pb.id', '=', 'pi.batch_id')
            ->leftJoin('receipts as rc', 'rc.id', '=', DB::raw('(SELECT x.id FROM receipts x WHERE x.redemption_id=r.id ORDER BY x.created_at DESC,x.id DESC LIMIT 1)'));
        $search = [self::POS, 'r.reference', 'CONVERT(ir.invoice_number USING utf8mb4)', 'o.name', 'p.name'];
        if ($actor->role === 'partner') {
            $q->whereIn('r.outlet_id', $actor->outletIds());
            array_push(
                $search,
                'ir.customer_name',
                'ir.email_key',
                'ir.phone_unverified',
                'c.name',
                "COALESCE(rc.status,'missing')",
                "COALESCE(pb.state,'unallocated')",
                'CAST(r.bill_poisha / 100 AS DECIMAL(15,2))',
                'CAST(se.payable_poisha / 100 AS DECIMAL(15,2))'
            );
        } elseif ($actor->role === 'admin') {
            $q->join('users as u', 'u.id', '=', 'r.user_id')
                ->leftJoin('contacts as ct', 'ct.id', '=', DB::raw("(SELECT t.id FROM contacts t WHERE t.user_id=u.id
                    AND t.kind='phone' ORDER BY t.verified_at DESC,t.id DESC LIMIT 1)"));
            array_push($search, 'r.id', 'u.name', 'u.email', 'v.code', 'ir.phone_unverified', 'ct.value');
        } else {
            $q->where('r.user_id', $actor->id);
        }
        if ($actor->role !== 'customer') {
            $adj = DB::table('settlement_adjustments')->selectRaw('redemption_id,SUM(delta_poisha) AS delta')->groupBy('redemption_id');
            $q->leftJoinSub($adj, 'adj', 'adj.redemption_id', '=', 'r.id')->leftJoin('payment_proofs as proof', 'proof.batch_id', '=', 'pb.id');
        }
        $term = $filters['search'] ?? '';
        if (preg_match('/^HC-…([a-f0-9]{8})$/iD', $term, $match)) {
            $q->whereRaw('RIGHT(r.reference,8)=?', [strtoupper($match[1])]);
        } elseif ($term !== '') {
            $phone = $actor->role === 'partner' ? preg_replace('/[^0-9]/', '', $term) : '';
            $q->where(function ($group) use ($search, $term, $phone) {
                if (strlen($phone) >= 7 && preg_match('/^[+()0-9 -]+$/D', $term)) {
                    $group->orWhereRaw("LOCATE(?, REGEXP_REPLACE(ir.phone_unverified,'[^0-9]',''))>0", [preg_replace('/^8801/', '01', $phone)]);
                }
                foreach ($search as $field) {
                    $group->orWhereRaw("LOCATE(LOWER(?),LOWER($field))>0", [$term]);
                }
            });
        }
        foreach (['partnerId' => 'p.id', 'branchId' => 'o.id', 'campaignId' => 'c.id'] as $key => $column) {
            if (isset($filters[$key])) {
                $q->where($column, $filters[$key]);
            }
        }
        foreach (['partner' => 'p.name', 'branch' => 'o.name', 'campaign' => 'c.name'] as $key => $column) {
            if (isset($filters[$key])) {
                $q->whereRaw("LOCATE(?,$column)>0", [$filters[$key]]);
            }
        }
        foreach (['receipt' => "COALESCE(rc.status,'missing')", 'payout' => "COALESCE(pb.state,'unallocated')"] as $key => $column) {
            if (($filters[$key] ?? 'all') !== 'all') {
                $q->whereRaw("$column=?", [$filters[$key]]);
            }
        }
        $band = ['below500' => '<', 'equal500' => '=', 'above500' => '>'][$filters['billBand'] ?? 'all'] ?? null;
        if ($band) {
            $q->where('r.bill_poisha', $band, 50000);
        }
        $amounts = [];
        foreach (['minBill' => '>=', 'maxBill' => '<='] as $key => $op) {
            if (isset($filters[$key])) {
                [$whole, $fraction] = explode('.', $filters[$key].'.');
                $amounts[$key] = (int) $whole * 100 + (int) str_pad($fraction, 2, '0');
                $q->where('r.bill_poisha', $op, $amounts[$key]);
            }
        }
        if (($amounts['minBill'] ?? 0) > ($amounts['maxBill'] ?? PHP_INT_MAX)) {
            Access::reject(422, 'invalid_range', 'Minimum bill exceeds maximum bill.');
        }
        if (isset($filters['from'], $filters['to']) && $filters['from'] > $filters['to']) {
            Access::reject(422, 'invalid_dates', 'Start date must not follow end date.');
        }
        foreach (['from' => '>=', 'to' => '<'] as $key => $op) {
            if (isset($filters[$key])) {
                $date = CarbonImmutable::parse($filters[$key], 'Asia/Dhaka');
                $q->where('r.created_at', $op, ($key === 'to' ? $date->addDay() : $date)->utc());
            }
        }
        return $q;
    }

    public function totals(Builder $query, CampaignUser $actor): Builder
    {
        $query->selectRaw('SUM(v.face_poisha) AS face,SUM(r.bill_poisha) AS bill,SUM(r.discount_poisha) AS discount,
            SUM(r.due_poisha) AS due,SUM(r.forfeited_poisha) AS forfeited');
        if ($actor->role !== 'customer') {
            $query->selectRaw("SUM(se.payable_poisha) AS payable,SUM(IF(se.receipt_approved=0,se.payable_poisha,0)) AS held,
                SUM(IF(pb.state='paid',pi.amount_poisha,0)) AS paid,SUM(COALESCE(adj.delta,0)) AS adjustment");
        }
        return $query;
    }

    public function details(Builder $query, CampaignUser $actor, array $filters): Builder
    {
        $query->selectRaw(self::POS." AS pos_code,r.id,c.name AS campaign_name,r.reference,r.created_at,r.bill_poisha,
            r.discount_poisha,r.due_poisha,r.forfeited_poisha,v.face_poisha,ir.invoice_number,o.name AS outlet_name,
            p.name AS partner_name,COALESCE(pb.state,'unallocated') AS payout_status,COALESCE(rc.status,'missing') AS receipt_status");
        if ($actor->role !== 'customer') {
            $query->selectRaw("se.payable_poisha,COALESCE(adj.delta,0) AS adjustment_poisha,
                IF(pb.state='paid',pi.amount_poisha,0) AS paid_poisha,proof.transfer_date");
        }
        if ($actor->role === 'partner') {
            $query->selectRaw("ir.customer_name, ir.email_key AS customer_email, NULLIF(ir.phone_unverified,'') AS customer_phone");
        } else {
            $query->addSelect('v.code as voucher_code');
        }
        if ($actor->role === 'admin') {
            $query->selectRaw('u.name AS customer_name,u.email AS customer_email,COALESCE(ct.value,ir.phone_unverified) AS customer_phone,
                ct.verified_at IS NOT NULL AS verified_phone,rc.id AS receipt_id');
        }
        return $query->orderBy(self::ORDER[$filters['sort'] ?? 'date'], $filters['direction'] ?? 'desc')->orderByDesc('r.id');
    }
}
