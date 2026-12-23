<?php

declare(strict_types=1);

namespace App\Services\Campaigns;

use App\Models\Campaign;
use App\Models\CampaignUser;
use App\Services\Auth\Access;
use Carbon\CarbonImmutable;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class VoucherIssuer
{
    // Called inside the transaction holding the invoice row lock.
    public function issue(object $invoice, ?string $campaignId = null): ?object
    {
        $query = Campaign::issuing();
        $campaign = ($campaignId ? $query->whereKey($campaignId) : $query->where('auto_slot', 1))
            ->lockForUpdate()->first();
        if (!$campaign || (!$campaignId && (!Eligibility::attested($invoice)
            || $campaign->minimum_usd_cents !== Eligibility::ATTESTED_MINIMUM))) {
            return null;
        }
        $branches = DB::table('campaign_outlets as co')->join('outlets as o', 'o.id', '=', 'co.outlet_id')
            ->where('co.campaign_id', $campaign->id)->where('o.active', 1)->where('o.archived', 0)
            ->orderBy('o.id')->sharedLock()->pluck('o.id');
        if ($branches->isEmpty()) {
            return null;
        }
        DB::statement(
            'INSERT INTO users (id,email,name) VALUES (?,?,?) ON DUPLICATE KEY UPDATE id=id',
            [(string)Str::uuid(), $invoice->email_key, $invoice->customer_name ?: 'Customer']
        );
        $user = CampaignUser::where('email', $invoice->email_key)->lockForUpdate()->firstOrFail();
        if ($user->role !== 'customer') {
            Access::reject(409, 'role_conflict', 'This email belongs to a staff or partner account.');
        }
        $id = (string)Str::uuid();
        $expiry = CarbonImmutable::now('UTC')->addDays($campaign->validity_days)->format('Y-m-d H:i:s.v');
        $code = $this->insert([
            'id' => $id, 'request_id' => $invoice->id, 'user_id' => $user->id, 'campaign_id' => $campaign->id,
            'offer' => $campaign->offer, 'terms' => $campaign->terms, 'terms_version' => $campaign->terms_version,
            'face_poisha' => $campaign->face_poisha, 'percent_bps' => $campaign->percent_bps,
            'minimum_usd_cents' => $campaign->minimum_usd_cents, 'expires_at' => $expiry,
            'source' => $campaignId ? 'manual' : 'upmind',
        ]);
        DB::table('voucher_outlets')->insert($branches->map(fn ($branch) => [
            'voucher_id' => $id,'outlet_id' => $branch,
        ])->all());
        DB::table('invoice_requests')->where('id', $invoice->id)->update(['state' => 'issued','reason' => null]);
        $voucher = (object)['id' => $id, 'offer' => $campaign->offer, 'expires_at' => $expiry, 'code' => $code];
        if (!$campaignId && config('campaign.email_owner') === 'app') {
            $this->notify($invoice, $voucher, false);
        }
        return $voucher;
    }

    private function insert(array $fields): string
    {
        // Preserve the original base-36 POS index, including legacy alphanumeric vouchers.
        $available = range(1, 9999);
        $taken = null;
        while ($available) {
            $pick = random_int(0, count($available) - 1);
            $digits = sprintf('%04d', $available[$pick]);
            $available[$pick] = $available[count($available) - 1];
            array_pop($available);
            $number = (int)base_convert($digits, 36, 10);
            $code = 'HC-'.$digits;
            if (isset($taken[$code]) || isset($taken[$number])) {
                continue;
            }
            try {
                DB::table('vouchers')->insert($fields + ['pos_number' => $number,'code' => $code]);
                return $code;
            } catch (UniqueConstraintViolationException $error) {
                if (!preg_match("/(?:'|\\.)(?:code|uq_voucher_pos_number)'/i", $error->getMessage())) {
                    throw $error;
                }
                if ($taken === null) {
                    $taken = [];
                    foreach (DB::table('vouchers')->get(['code','pos_number']) as $row) {
                        $taken[$row->code] = $taken[$row->pos_number] = true;
                    }
                }
            }
        }
        Access::reject(409, 'codes_full', 'All four-digit voucher codes are in use.');
    }

    public function notify(object $invoice, object $voucher, bool $manual, ?string $phone = null): void
    {
        $url = rtrim(config('app.url'), '/').'/dashboard';
        $expires = CarbonImmutable::parse($voucher->expires_at, 'UTC')->setTimezone('Asia/Dhaka');
        $expiry = $expires->format('j F Y, H:i');
        $subject = 'Your hosting.com Coffee & Food voucher is ready';
        $this->queue(($manual ? 'manual-email:' : 'voucher-ready:').$voucher->id, 'email', [
            'template' => 'ready_voucher', 'to' => $invoice->signed_email, 'invoiceNumber' => $invoice->invoice_number,
            'url' => $url, 'subject' => $subject,
            'message' => implode("\n\n", [$subject, $voucher->offer, "Invoice: $invoice->invoice_number",
                "Coupon code: $voucher->code", "Valid until $expiry (Bangladesh time).",
                "Sign in at $url with $invoice->signed_email. We’ll email you a separate one-time login code.",
                'Choose an eligible outlet or scan its QR code at the counter. You can use this voucher once.']),
        ]);
        if ($phone) {
            $this->queue('manual-voucher:'.$voucher->id, 'sms', [
                'template' => 'manual_voucher', 'to' => $phone,
                'message' => "Hosting.com invoice $invoice->invoice_number | Voucher $voucher->code | Expires ".$expires->format('d/m/Y')." | $url",
            ]);
        }
    }

    private function queue(string $key, string $kind, array $payload): void
    {
        DB::table('delivery_outbox')->insert([
            'id' => (string)Str::uuid(), 'delivery_key' => $key, 'kind' => $kind,
            'payload' => json_encode($payload, JSON_THROW_ON_ERROR),
            'next_run' => DB::raw('UTC_TIMESTAMP(3)'), 'queued_at' => DB::raw('UTC_TIMESTAMP(3)'),
        ]);
    }
}
