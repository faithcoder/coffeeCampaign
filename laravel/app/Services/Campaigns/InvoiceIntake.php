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

    public function validate(string $raw, string $secret): array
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
        $data = validator($body, [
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
        return $data;
    }

    public function receive(array $data): array
    {
        return DB::transaction(function () use ($data) {
            $id = (string)Str::uuid();
            $number = $data['invoiceNumber'];
            $email = strtolower($data['email']);
            $review = config('campaign.review') !== false;
            DB::statement(
                "INSERT INTO invoice_requests
                (id,invoice_number,signed_email,email_key,phone_unverified,customer_name,reason,eligibility)
                VALUES (?,?,?,?,?,?,?,'upstream_attested') ON DUPLICATE KEY UPDATE id=id",
                [$id,$number,$data['email'],$email,$data['phone'],$data['customerName'] ?? '',
                    $review ? 'staff_review' : 'no_auto_campaign']
            );
            $invoice = DB::table('invoice_requests')->where('invoice_number', $number)->lockForUpdate()->first();
            if ($invoice->email_key !== $email) {
                Access::reject(409, 'invoice_used', 'Invoice is associated with another account.');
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

    public function decide(string $actor, string $id, string $decision, string $reason): array
    {
        DB::transaction(function () use ($actor, $id, $decision, $reason) {
            $invoice = DB::table('invoice_requests')->where('id', $id)->lockForUpdate()->first();
            if (!$invoice || $invoice->state !== 'pending_review') {
                Access::reject(409, 'invalid_state', 'Request is no longer pending.');
            }
            if ($decision === 'approve') {
                if (!$this->issuer->issue($invoice)) {
                    Access::reject(409, 'no_auto_campaign', 'An eligible request and an active automatic campaign are required.');
                }
            } else {
                DB::table('invoice_requests')->where('id', $id)->update(['state' => 'rejected','reason' => $reason]);
            }
            Access::audit($actor, 'request.'.$decision, $id, ['reason' => $reason]);
        }, 3);
        $message = config('campaign.email_owner') === 'app'
            ? 'Voucher issued. Email queued for the Test Inbox.'
            : 'Arrange Upmind replay so it sends the ready email once.';
        return ['status' => $decision,'message' => $decision === 'reject' ? 'Request rejected.' : $message];
    }
}
