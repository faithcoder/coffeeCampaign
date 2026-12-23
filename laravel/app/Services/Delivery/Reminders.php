<?php

declare(strict_types=1);

namespace App\Services\Delivery;

use App\Services\Counter\TestOutbox;
use Illuminate\Support\Facades\DB;

final class Reminders
{
    public function __construct(private TestOutbox $outbox)
    {
    }

    public function queue(): int
    {
        $url = rtrim(config('app.url'), '/').'/dashboard';
        $due = DB::table('vouchers as v')->join('users as u', 'u.id', '=', 'v.user_id')
            ->where('v.state', 'available')->whereRaw('v.expires_at>UTC_TIMESTAMP(3) AND v.expires_at<=UTC_TIMESTAMP(3)+INTERVAL 24 HOUR')
            ->whereRaw("NOT EXISTS (SELECT 1 FROM delivery_outbox WHERE delivery_key=CONCAT('expiry:',v.id))")
            ->orderBy('v.expires_at')->orderBy('v.id')->limit(100)->lock('for update skip locked')->get(['v.id', 'u.email']);
        foreach ($due as $row) {
            $this->outbox->message('expiry:'.$row->id, 'voucher_expiry', $row->email, compact('url'));
        }
        $missing = DB::table('redemptions as r')->join('users as u', 'u.id', '=', 'r.user_id')
            ->whereRaw('r.created_at<=UTC_TIMESTAMP(3)-INTERVAL 24 HOUR')
            ->whereRaw('NOT EXISTS (SELECT 1 FROM receipts WHERE redemption_id=r.id)')
            ->whereRaw("NOT EXISTS (SELECT 1 FROM delivery_outbox WHERE delivery_key=CONCAT('receipt:',r.id))")
            ->orderBy('r.created_at')->orderBy('r.id')->limit(100)->lock('for update skip locked')->get(['r.id', 'u.email']);
        foreach ($missing as $row) {
            $this->outbox->message('receipt:'.$row->id, 'receipt_reminder', $row->email, ['url' => $url.'?receipt='.$row->id]);
        }
        return $due->count() + $missing->count();
    }
}
