<?php

declare(strict_types=1);

namespace App\Services\Campaigns;

use App\Services\Auth\Access;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use JsonException;

final class InvoiceIntake
{
    public const NUMBER = 'regex:~^[A-Za-z0-9/_.#-]{3,64}$~D';

    public function __construct(private VoucherIssuer $issuer)
    {
    }

    public function validate(string $raw, string $secret, bool $paid = false): array
    {
        try {
            $body = json_decode($raw, true, 16, JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            $body = null;
        }
        if (!is_array($body) || array_diff(['invoiceNumber','email','phone','validatedCode'], array_keys($body))) {
            Access::reject(400, 'invalid_request', 'Required fields are missing.');
        }
        if (is_string($body['phone'])) {
            $body['phone'] = str_replace([' ','-'], '', $body['phone']);
        }
        $payment = $paid ? [
            'customerId' => ['sometimes','string','regex:/^[A-Za-z0-9_.:-]{1,128}$/D'],
            'amountMinor' => 'required|integer:strict|between:1,999999999999',
            'currency' => 'required|string|in:USD',
            'paymentStatus' => 'required|string|in:paid',
            'paidAt' => 'required|string|date_format:Y-m-d\TH:i:s\Z',
        ] : [];
        $data = validator($body, $payment + [
            'invoiceNumber' => ['required','string',self::NUMBER],
            'email' => ['required','string','email:filter','max:254','regex:/^[\x21-\x7e]+$/D'],
            'phone' => ['required','string','regex:/^(?:\+88)?01[0-9]{9}$/D'],
            'customerName' => 'sometimes|string|max:120', 'validatedCode' => 'present|string',
        ])->validate();
        if (strlen($secret) < 32 || preg_match('/[\s"\']/', $secret)) {
            Access::reject(503, 'not_configured', 'Invoice intake is disabled.');
        }
        $expected = hash_hmac('sha256', $data['invoiceNumber'].':'.$data['email'], $secret);
        if (!hash_equals($expected, $data['validatedCode'])) {
            Access::reject(401, 'invalid_code', 'Invalid signature.');
        }
        if ($paid) {
            if (CarbonImmutable::parse($data['paidAt'])->timestamp > time() + 300) {
                Access::reject(422, 'invalid_fields', 'Payment time is in the future.');
            }
            $attributes = $data;
            unset($attributes['validatedCode']);
            ksort($attributes);
            $data['fingerprint'] = hash('sha256', json_encode($attributes, JSON_THROW_ON_ERROR));
        }
        return $data;
    }

    public function receive(array $data): array
    {
        return DB::transaction(function () use ($data) {
            $id = (string)Str::uuid();
            $number = $data['invoiceNumber'];
            $email = strtolower($data['email']);
            $review = config('campaign.review') !== false;
            $paid = isset($data['amountMinor']);
            $campaign = $paid ? \App\Models\Campaign::issuing()->where('auto_slot', 1)->lockForUpdate()->first() : null;
            $below = $campaign && $data['amountMinor'] <= $campaign->minimum_usd_cents;
            DB::statement(
                "INSERT INTO invoice_requests
                (id,invoice_number,signed_email,email_key,phone_unverified,customer_name,reason,eligibility,
                 upmind_customer_id,paid_usd_cents,payment_fingerprint,upmind_callback_target,state)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE id=id",
                [$id,$number,$data['email'],$email,$data['phone'],$data['customerName'] ?? '',
                    $below ? 'below_threshold' : ($review ? 'staff_review' : 'no_auto_campaign'),
                    $paid ? 'local_verified' : 'upstream_attested', $data['customerId'] ?? null,
                    $data['amountMinor'] ?? null, $data['fingerprint'] ?? null, $paid ? Upmind::target() : null,
                    $below ? 'rejected' : 'pending_review']
            );
            $invoice = DB::table('invoice_requests')->where('invoice_number', $number)->lockForUpdate()->first();
            if ($invoice->email_key !== $email) {
                Access::reject(409, 'invoice_used', 'Invoice is associated with another account.');
            }
            // A later authenticated payment can supply the missing evidence, without reopening a decision.
            if ($paid && $invoice->eligibility === 'review' && $invoice->reason === 'customer_sync'
                && $invoice->state === 'pending_review') {
                if ($invoice->upmind_customer_id !== null && isset($data['customerId']) && $invoice->upmind_customer_id !== $data['customerId']) {
                    Access::reject(409, 'invoice_conflict', 'The invoice belongs to another customer.');
                }
                DB::table('invoice_requests')->where('id', $invoice->id)->update([
                    'signed_email' => $data['email'], 'phone_unverified' => $data['phone'],
                    'paid_usd_cents' => $data['amountMinor'], 'payment_fingerprint' => $data['fingerprint'],
                    'upmind_customer_id' => $data['customerId'] ?? $invoice->upmind_customer_id,
                    'upmind_callback_target' => Upmind::target(), 'eligibility' => 'local_verified',
                    'state' => $below ? 'rejected' : 'pending_review', 'reason' => $below ? 'below_threshold' : 'staff_review',
                ]);
                $invoice = DB::table('invoice_requests')->where('id', $invoice->id)->first();
            }
            if ($invoice->payment_fingerprint !== ($data['fingerprint'] ?? null)) {
                Access::reject(409, 'invoice_changed', 'Invoice details differ from the first request.');
            }
            if ($invoice->state === 'rejected') {
                return [200, ['status' => 'rejected','invoiceNumber' => $number]];
            }
            $voucher = DB::table('vouchers')->where('request_id', $invoice->id)->first();
            $existing = (bool)$voucher;
            if (!$review && !$voucher && $invoice->id === $id) {
                $voucher = $this->issuer->issue($invoice);
            }
            if (!$voucher) {
                return [202, ['status' => 'pending_review','invoiceNumber' => $number,'reason' => $invoice->reason,
                    'message' => 'Request is awaiting review.']];
            }
            return [$existing ? 200 : 201, [
                'status' => $existing ? 'already_issued' : 'issued','invoiceNumber' => $number,
                'voucher' => ['offer' => $voucher->offer,'expiresAt' => CarbonImmutable::parse($voucher->expires_at, 'UTC')->format('Y-m-d\TH:i:s.v\Z')],
                'loginUrl' => rtrim(config('app.url'), '/').'/dashboard',
            ]];
        }, 3);
    }

    public function decide(string $actor, string $id, string $decision, ?string $reason, bool $canApproveSync = false): array
    {
        $sms = DB::transaction(function () use ($actor, $id, $decision, $reason, $canApproveSync) {
            $invoice = DB::table('invoice_requests')->where('id', $id)->lockForUpdate()->first();
            if (!$invoice || $invoice->state !== 'pending_review') {
                Access::reject(409, 'invalid_state', 'Request is no longer pending.');
            }
            $sync = $invoice->eligibility === 'review' && $invoice->reason === 'customer_sync';
            if ($decision === 'approve') {
                if ($sync && !$canApproveSync) {
                    Access::reject(403, 'reauthenticate', 'Sign in again with your administrator password to approve this request.');
                }
                $voucher = $this->issuer->issue($invoice, confirmedSync: $sync, approval: true);
                if (!$voucher) {
                    Access::reject(409, 'no_auto_campaign', 'An eligible request and an active automatic campaign are required.');
                }
            } else {
                DB::table('invoice_requests')->where('id', $id)->update(['state' => 'rejected','reason' => $reason]);
            }
            $smsQueued = $voucher->smsQueued ?? false;
            Access::audit($actor, 'request.'.$decision, $id, [
                'reason' => $reason, 'customerSync' => $sync, 'smsQueued' => $smsQueued,
            ]);
            return $smsQueued;
        }, 3);
        $message = match (true) {
            $decision === 'reject' => 'Request rejected.',
            config('campaign.email_owner') !== 'app' => 'Arrange Upmind replay so it sends the ready email once.',
            $sms => 'Voucher issued. Email and SMS queued.',
            default => 'Voucher issued. Email queued. SMS skipped because no eligible mobile number was available.',
        };
        return ['status' => $decision,'message' => $message,'smsQueued' => $sms];
    }
}
