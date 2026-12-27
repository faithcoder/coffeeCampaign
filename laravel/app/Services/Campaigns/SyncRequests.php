<?php

declare(strict_types=1);

namespace App\Services\Campaigns;

use App\Services\Auth\Access;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class SyncRequests
{
    // Only validated, server-authenticated inbox records may enter manual review.
    public function enqueue(array $record): bool
    {
        if (($record['authenticated'] ?? false) !== true || empty($record['invoiceNumber'])) {
            return false;
        }
        $number = $record['invoiceNumber'];
        $email = strtolower($record['email']);
        return DB::transaction(function () use ($record, $number, $email) {
            $id = (string) Str::uuid();
            DB::statement("INSERT INTO invoice_requests
                (id, invoice_number, signed_email, email_key, phone_unverified, customer_name,
                upmind_customer_id, eligibility, reason, state, created_at)
                VALUES (?,?,?,?,?,?,?,'review','customer_sync','pending_review',FROM_UNIXTIME(?))
                ON DUPLICATE KEY UPDATE id=id", [
                $id, $number, $record['email'], $email, str_replace([' ', '-'], '', $record['phone'] ?? ''),
                $record['customerName'] ?? '', $record['customerId'] ?? null, $record['received'] ?? time(),
            ]);
            $row = DB::table('invoice_requests')->where('invoice_number', $number)->lockForUpdate()->first();
            if ($row->email_key !== $email || ($row->upmind_customer_id !== null && isset($record['customerId'])
                && $row->upmind_customer_id !== $record['customerId'])) {
                Access::reject(409, 'invoice_conflict', 'The invoice already belongs to another customer.');
            }
            if ($row->id !== $id) {
                return false;
            }
            Access::audit(null, 'request.synced', $id);
            return true;
        }, 3);
    }

    public function backfill(UnsignedInbox $inbox): int
    {
        $records = array_filter($inbox->records(), fn ($r) => ($r['authenticated'] ?? false) === true && !empty($r['invoiceNumber']));
        if (!$records) {
            return 0;
        }
        $known = DB::table('invoice_requests')->whereIn('invoice_number', array_column($records, 'invoiceNumber'))
            ->pluck('invoice_number')->flip();
        $count = 0;
        foreach (array_reverse($records) as $record) {
            $number = $record['invoiceNumber'];
            if (!$known->has($number)) {
                $count += (int) $this->enqueue($record);
                $known->put($number, true);
            }
        }
        return $count;
    }
}
