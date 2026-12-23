<?php

declare(strict_types=1);

namespace App\Services\Admin;

use App\Services\Campaigns\Catalog;
use Carbon\CarbonImmutable;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

final class Analytics
{
    public function dashboard(int $hours): array
    {
        // Use the same committed snapshot for the cards, chart and recent visits.
        DB::statement('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
        return DB::transaction(function () use ($hours) {
            $end = CarbonImmutable::parse(DB::scalar('SELECT UTC_TIMESTAMP(3)'), 'UTC');
            $start = $end->subHours($hours);
            $range = [$start->format('Y-m-d H:i:s.v'), $end->format('Y-m-d H:i:s.v')];
            $summary = DB::selectOne("SELECT
                (SELECT COUNT(*) FROM vouchers WHERE created_at BETWEEN ? AND ?) AS issued,
                (SELECT COUNT(*) FROM users WHERE role='customer' AND created_at BETWEEN ? AND ?) AS customers,
                COUNT(*) AS redeemed, COALESCE(SUM(discount_poisha),0) AS discount,
                COALESCE(SUM(bill_poisha),0) AS bills, COUNT(DISTINCT partner_id) AS partners
                FROM redemptions WHERE created_at BETWEEN ? AND ?", [...$range, ...$range, ...$range]);
            $tasks = DB::selectOne("SELECT
                (SELECT COUNT(*) FROM invoice_requests WHERE state='pending_review') AS requests,
                (SELECT COUNT(*) FROM receipts WHERE status='submitted') AS receipts,
                (SELECT COUNT(*) FROM payout_batches WHERE state='reserved') AS payouts,
                (SELECT COUNT(*) FROM delivery_outbox WHERE state='failed') AS deliveries");
            $buckets = $this->buckets($range, $hours * 150);
            $visits = DB::table('redemptions as r')->whereBetween('r.created_at', $range)
                ->selectRaw("COALESCE((SELECT rc.status FROM receipts rc WHERE rc.redemption_id=r.id
                    ORDER BY rc.created_at DESC,rc.id DESC LIMIT 1),'missing') AS receipt_status");
            $statuses = DB::query()->fromSub(clone $visits, 'visits')->selectRaw('receipt_status,COUNT(*) AS n')
                ->groupBy('receipt_status')->orderBy('receipt_status')->get();
            $recent = $visits->join('users as u', 'u.id', '=', 'r.user_id')->join('partners as p', 'p.id', '=', 'r.partner_id')
                ->join('outlets as o', 'o.id', '=', 'r.outlet_id')
                ->addSelect(
                    'r.id',
                    'r.reference',
                    'r.created_at',
                    'r.discount_poisha',
                    'r.bill_poisha',
                    'u.name as customer',
                    'p.name as partner',
                    'o.name as branch'
                )
                ->orderByDesc('r.created_at')->orderByDesc('r.id')->limit(6)->get()->map(function ($row) {
                    $row->receipt = $row->receipt_status;
                    unset($row->receipt_status);
                    return Catalog::dates((array) $row);
                });
            return compact('summary', 'tasks', 'buckets', 'statuses', 'recent')
                + ['since' => $start->toISOString(), 'until' => $end->toISOString()];
        });
    }

    private function buckets(array $range, int $seconds): array
    {
        $events = fn (string $table, string $metrics): Builder => DB::table($table)
            ->selectRaw("LEAST(23,FLOOR(TIMESTAMPDIFF(SECOND,?,created_at)/?)) AS bucket,$metrics", [$range[0], $seconds])
            ->whereBetween('created_at', $range);
        $series = $events('vouchers', '1 AS issued,0 AS redeemed,0 AS discount,0 AS customers')
            ->unionAll($events('redemptions', '0,1,discount_poisha,0'))
            ->unionAll($events('users', '0,0,0,1')->where('role', 'customer'));
        return DB::query()->fromSub($series, 'events')->selectRaw('bucket,SUM(issued) AS issued,
            SUM(redeemed) AS redeemed,SUM(discount) AS discount,SUM(customers) AS customers')
            ->groupBy('bucket')->orderBy('bucket')->get()->all();
    }
}
