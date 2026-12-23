<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Services\CampaignSchema;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Throwable;

final class CheckOperations extends Command
{
    protected $signature = 'campaign:operations';
    protected $description = 'Check Test delivery backlog, refund status and private storage';

    public static function alerts(array $metrics): array
    {
        return array_keys(array_filter([
            'failed_deliveries' => $metrics['failed'],
            'expired_leases' => $metrics['expiredLeases'],
            'queue_overdue' => $metrics['oldestOverdueSeconds'] >= 300,
            'refund_sync_failed' => $metrics['failedRefunds'],
            'storage_low' => $metrics['storageFreePercent'] < 10,
            'storage_unavailable' => !$metrics['storageWritable'],
        ]));
    }

    public function handle(CampaignSchema $schema): int
    {
        try {
            $schema->verify();
            $row = DB::selectOne("SELECT
                COUNT(IF(state='failed',1,NULL)) AS failed,
                COUNT(IF(state='leased' AND lease_until<=UTC_TIMESTAMP(3),1,NULL)) AS expired,
                COALESCE(MAX(IF(state='pending' AND next_run<UTC_TIMESTAMP(3),
                    TIMESTAMPDIFF(SECOND,next_run,UTC_TIMESTAMP(3)),0)),0) AS overdue,
                (SELECT COUNT(*) FROM redemptions WHERE refund_sync='failed') AS refunds
                FROM delivery_outbox WHERE state IN ('failed','pending','leased')");
            $root = config('filesystems.disks.local.root');
            $total = @disk_total_space($root);
            $free = @disk_free_space($root);
            $metrics = [
                'failed' => (int) $row->failed, 'expiredLeases' => (int) $row->expired,
                'oldestOverdueSeconds' => (int) $row->overdue, 'failedRefunds' => (int) $row->refunds,
                'storageFreePercent' => $total ? (int) floor(100 * $free / $total) : 0,
                'storageWritable' => is_dir($root) && is_writable($root) && is_executable($root),
            ];
            $alerts = self::alerts($metrics);
            $this->line(json_encode(compact('metrics', 'alerts'), JSON_THROW_ON_ERROR));
            return $alerts ? self::FAILURE : self::SUCCESS;
        } catch (Throwable) {
            $this->error('Unable to check Test configuration or database.');
            return self::INVALID;
        }
    }
}
