<?php

declare(strict_types=1);

namespace App\Services\Campaigns;

use App\Models\CampaignUser;
use App\Services\Auth\Access;
use App\Services\Auth\Contacts;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class ManualVouchers
{
    public function __construct(private VoucherIssuer $issuer)
    {
    }

    public function paid(string $number, string $email): object
    {
        $invoice = DB::table('invoice_requests')->where('invoice_number', $number)->lockForUpdate()->first();
        if (!$invoice) {
            Access::reject(422, 'payment_unknown', 'No signed payment found. Check the invoice number or wait for payment confirmation.');
        }
        if ($invoice->state === 'issued' || DB::table('vouchers')->where('request_id', $invoice->id)->exists()) {
            Access::reject(409, 'invoice_used', 'A voucher was already issued for this invoice.');
        }
        if ($invoice->state === 'pending_review' && ($invoice->reason === 'customer_sync' || isset($invoice->paid_usd_cents))) {
            Access::reject(409, 'review_required', 'Open this invoice in Requests to approve it using the original customer details.');
        }
        if (!Eligibility::attested($invoice)) {
            Access::reject(409, 'not_eligible', 'This invoice is not eligible for issuance.');
        }
        if ($invoice->email_key !== $email) {
            Access::reject(409, 'email_mismatch', 'Invoice and customer email do not match.');
        }
        return $invoice;
    }

    private function reserve(string $reference, string $email, string $name): array
    {
        $id = (string)Str::uuid();
        DB::statement("INSERT INTO invoice_requests
            (id,invoice_number,signed_email,email_key,phone_unverified,customer_name,eligibility)
            VALUES (?,?,?,?,'',?,'review') ON DUPLICATE KEY UPDATE id=id", [$id,$reference,$email,$email,$name]);
        $invoice = DB::table('invoice_requests')->where('invoice_number', $reference)->lockForUpdate()->first();
        return [$invoice, $invoice->id === $id];
    }

    private function exception(CampaignUser $actor, array $data, string $email): object
    {
        if (!$actor->staffAccess) {
            Access::reject(403, 'staff_only', 'Sign in with an administrator password to issue an exception.');
        }
        $number = strtoupper($data['invoiceNumber']);
        if (empty($data['exceptionReason']) || strlen($number) > 57) {
            Access::reject(422, 'invalid_exception', 'Enter a reason and a custom number of up to 57 characters.');
        }
        if (DB::table('invoice_requests')->whereIn(DB::raw('UPPER(invoice_number)'), [$number,'CUSTOM:'.$number])->exists()) {
            Access::reject(409, 'invoice_exists', 'This invoice number is already recorded.');
        }
        [$invoice,$created] = $this->reserve('SPECIAL:'.$number, $email, '');
        if (!$created) {
            Access::reject(409, 'invoice_used', 'This custom invoice number has already been used.');
        }
        return $invoice;
    }

    public function customer(CampaignUser $actor, array $data): array
    {
        $email = strtolower($data['email']);
        $phone = Contacts::phone($data['phone']);
        $custom = $data['customInvoice'] ?? false;
        $sms = $data['sendSms'] ?? true;
        return DB::transaction(function () use ($actor, $data, $email, $phone, $custom, $sms) {
            $invoice = $custom ? $this->exception($actor, $data, $email) : $this->paid($data['invoiceNumber'], $email);
            $invoice->customer_name = $data['name'] ?? $invoice->customer_name;
            DB::table('invoice_requests')->where('id', $invoice->id)
                ->update(['phone_unverified' => $phone,'customer_name' => $invoice->customer_name]);
            $voucher = $this->issue($invoice, $data['campaignId']);
            $userId = CampaignUser::where('email', $email)->value('id');
            if (DB::table('contacts')->where('kind', 'phone')
                ->whereRaw('((value=? AND user_id<>?) OR (user_id=? AND value<>?))', [$phone,$userId,$userId,$phone])
                ->lockForUpdate()->first()) {
                Access::reject(409, 'phone_conflict', 'Check the verified customer phone number.');
            }
            $this->issuer->notify($invoice, $voucher, true, $sms ? $phone : null);
            Access::audit($actor->id, 'customer.voucher_issued', $voucher->id, [
                'invoiceNumber' => $invoice->invoice_number, 'campaignId' => $data['campaignId'],
                'sendSms' => $sms, 'eligibilityConfirmed' => !$custom, 'customInvoice' => $custom,
                ...($custom ? ['reason' => $data['exceptionReason']] : []),
            ]);
            return [
                'invoiceNumber' => $invoice->invoice_number, 'code' => $voucher->code,
                'emailDelivery' => 'Queued','delivery' => $sms ? 'Queued' : 'SMS not requested',
                'expires' => CarbonImmutable::parse($voucher->expires_at, 'UTC')->toISOString(),
            ];
        }, 3);
    }

    private function issue(object $invoice, string $campaignId): object
    {
        return $this->issuer->issue($invoice, $campaignId)
            ?? Access::reject(409, 'unavailable', 'Choose an active campaign with an open branch.');
    }

    public function grant(string $actor, array $data): array
    {
        return DB::transaction(function () use ($actor, $data) {
            $customer = CampaignUser::where('email', strtolower($data['email']))->where('role', 'customer')->first()
                ?? Access::reject(422, 'unknown_customer', 'Choose an existing customer email.');
            $reference = 'TEST:'.strtoupper($data['reference']);
            [$invoice,$created] = $this->reserve($reference, $customer->email, $customer->name);
            if (!$created) {
                $prior = DB::table('vouchers')->where('request_id', $invoice->id)->where('source', 'manual')->first();
                if (!$prior || $invoice->email_key !== $customer->email || $prior->campaign_id !== $data['campaignId']) {
                    Access::reject(409, 'reference_used', 'This grant reference is already in use.');
                }
                return ['id' => $prior->id, 'message' => 'This voucher was already issued. No duplicate created.'];
            }
            $voucher = $this->issue($invoice, $data['campaignId']);
            Access::audit($actor, 'voucher.issued', $voucher->id, ['reference' => $reference,'reason' => $data['reason']]);
            return ['id' => $voucher->id,'message' => "Test voucher issued to $customer->email."];
        }, 3);
    }

    public function change(string $actor, string $id, string $action, string $reason): string
    {
        $state = $action === 'expire' ? 'expired' : 'revoked';
        DB::transaction(function () use ($actor, $id, $state, $reason) {
            $changed = DB::table('vouchers')->where('id', $id)->where('state', 'available')
                ->whereRaw('expires_at > UTC_TIMESTAMP(3)')->update(['state' => $state]);
            if (!$changed) {
                Access::reject(409, 'unavailable', 'Only unused, unexpired vouchers can be changed.');
            }
            Access::audit($actor, 'voucher.'.$state, $id, ['reason' => $reason]);
        });
        return $state;
    }
}
