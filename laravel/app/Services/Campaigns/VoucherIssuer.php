<?php

declare(strict_types=1);

namespace App\Services\Campaigns;

use App\Models\Campaign;
use App\Models\CampaignUser;
use App\Services\Auth\Access;
use App\Services\Delivery\DeliveryPolicy;
use Carbon\CarbonImmutable;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class VoucherIssuer
{
    // Called inside the transaction holding the invoice row lock.
    public function issue(object $invoice, ?string $campaignId = null, bool $confirmedSync = false, bool $approval = false): ?object
    {
        $query = Campaign::issuing();
        $campaign = ($campaignId ? $query->whereKey($campaignId) : $query->where('auto_slot', 1))
            ->lockForUpdate()->first();
        if (!$campaign) {
            return null;
        }
        if ($confirmedSync) {
            if ($invoice->state !== 'pending_review' || $invoice->eligibility !== 'review' || $invoice->reason !== 'customer_sync'
                || isset($invoice->paid_usd_cents) || $campaignId || config('campaign.email_owner') !== 'app'
                || config('campaign.mail_suppressed') !== true) {
                return null;
            }
        } elseif (isset($invoice->paid_usd_cents)) {
            if (config('campaign.email_owner') !== 'app' || config('campaign.mail_suppressed') !== true) {
                Access::reject(409, 'sender', 'Confirm application-only voucher email ownership first.');
            }
            if ($campaignId || $invoice->state !== 'pending_review' || $invoice->paid_usd_cents <= $campaign->minimum_usd_cents) {
                return null;
            }
        } elseif ((!$campaignId && !Eligibility::attested($invoice))
            || (Eligibility::attested($invoice) && $campaign->minimum_usd_cents !== Eligibility::ATTESTED_MINIMUM)) {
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
            'source' => ($campaignId || $confirmedSync) ? 'manual' : 'upmind',
        ]);
        DB::table('voucher_outlets')->insert($branches->map(fn ($branch) => [
            'voucher_id' => $id,'outlet_id' => $branch,
        ])->all());
        DB::table('invoice_requests')->where('id', $invoice->id)->update(['state' => 'issued','reason' => null]);
        $voucher = (object)['id' => $id, 'offer' => $campaign->offer, 'expires_at' => $expiry, 'code' => $code];
        if (!$campaignId && config('campaign.email_owner') === 'app') {
            $phone = $approval ? $this->approvalPhone($user->id, $invoice->phone_unverified) : null;
            $this->notify($invoice, $voucher, false, $phone);
            $voucher->smsQueued = $phone !== null;
        }
        return $voucher;
    }

    private function approvalPhone(string $customerId, string $submitted): ?string
    {
        $contacts = DB::table('contacts')->where('kind', 'phone');
        $verified = (clone $contacts)->where('user_id', $customerId)->whereNotNull('verified_at')
            ->orderByDesc('verified_at')->sharedLock()->value('value');
        $destination = DeliveryPolicy::destination('sms', $verified ?? $submitted);
        if (!$destination) {
            return null;
        }
        $phone = '+'.$destination;
        if ($contacts->where('value', $phone)->where('user_id', '<>', $customerId)->sharedLock()->first()) {
            return null;
        }
        return $phone;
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

    public function resend(string $id, string $actor, array $data): array
    {
        $channel = $data['channel'];
        $key = "reissue:$channel:$id:".$data['requestId'];
        return DB::transaction(function () use ($actor, $channel, $data, $id, $key) {
            $voucher = DB::table('vouchers')->where('id', $id)->where('state', 'available')
                ->whereRaw('expires_at>UTC_TIMESTAMP(3)')->lockForUpdate()->first()
                ?? Access::reject(409, 'unavailable', 'Only unused, unexpired vouchers can be resent.');
            $invoice = DB::table('invoice_requests')->where('id', $voucher->request_id)->first();
            if ($voucher->source === 'upmind' && config('campaign.email_owner') !== 'app') {
                Access::reject(409, 'sender', 'Confirm application email ownership first.');
            }
            if (DB::table('delivery_outbox')->where('delivery_key', $key)->exists()) {
                return ['message' => 'This send request was already recorded.'];
            }
            $phone = null;
            if ($channel === 'sms') {
                $submitted = $invoice->paid_usd_cents !== null || ($voucher->source === 'manual' && !str_starts_with($invoice->invoice_number, 'TEST:'))
                    ? $invoice->phone_unverified : '';
                $phone = $this->approvalPhone($voucher->user_id, $submitted);
                if (!$phone) {
                    Access::reject(409, 'phone', 'No eligible customer phone is available.');
                }
            }
            if (DB::table('delivery_outbox')->where('delivery_key', 'like', "reissue:$channel:$id:%")
                ->whereRaw('created_at > UTC_TIMESTAMP(3) - INTERVAL 1 HOUR')->count() >= 3) {
                Access::reject(429, 'rate_limited', 'Limit of three resends per channel per voucher per hour.');
            }
            $this->notify($invoice, $voucher, false, $phone, $key);
            Access::audit($actor, 'voucher.resent', $id, ['channel' => $channel, 'reason' => $data['reason']]);
            $payload = json_decode(DB::table('delivery_outbox')->where('delivery_key', $key)->value('payload'));
            return ['message' => isset($payload->transport) ? 'Queued for '.$payload->transport.'.' : 'Queued in the local Test inbox only.'];
        });
    }

    public function notify(object $invoice, object $voucher, bool $manual, ?string $phone = null, ?string $resend = null): void
    {
        $url = rtrim(config('app.url'), '/').'/dashboard';
        $expires = CarbonImmutable::parse($voucher->expires_at, 'UTC')->setTimezone('Asia/Dhaka');
        $expiry = $expires->format('j F Y, H:i');
        $templates = app(\App\Services\Delivery\Templates::class);
        $values = ['invoice' => $invoice->invoice_number, 'offer' => $voucher->offer,
            'email' => $invoice->signed_email, 'code' => $voucher->code, 'url' => $url];
        if (!$phone || !$resend) {
            [, $message, $templateRevision, $subject] = $templates->message('ready_voucher', $values + ['expiry' => $expiry]);
            $this->queue($resend ?? (($manual ? 'manual-email:' : 'voucher-ready:').$voucher->id), 'email', [
                'template' => 'ready_voucher', 'to' => $invoice->signed_email, 'invoiceNumber' => $invoice->invoice_number,
                'url' => $url, 'subject' => $subject, 'message' => $message, 'templateRevision' => $templateRevision,
            ]);
        }
        if ($phone) {
            [, $message, $templateRevision] = $templates->message('manual_voucher', $values + ['expiry' => $expires->format('d/m/Y')]);
            $this->queue($resend ?? ('manual-voucher:'.$voucher->id), 'sms', [
                'template' => 'manual_voucher', 'to' => $phone, 'message' => $message, 'templateRevision' => $templateRevision,
            ]);
        }
    }

    private function queue(string $key, string $kind, array $payload): void
    {
        app(\App\Services\Counter\TestOutbox::class)->enqueue($key, $kind, $payload);
    }
}
