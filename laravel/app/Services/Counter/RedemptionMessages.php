<?php

declare(strict_types=1);

namespace App\Services\Counter;

use App\Services\Campaigns\Catalog;
use App\Services\Settlement;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

final class RedemptionMessages
{
    public function __construct(private TestOutbox $outbox)
    {
    }

    private function amount(int $poisha): string
    {
        return sprintf('%d.%02d', intdiv($poisha, 100), $poisha % 100);
    }

    public function notifyShop(string $id, object $voucher, object $branch, Settlement $totals): array
    {
        $phone = DB::table('contacts')->where(['user_id' => $voucher->user_id,'kind' => 'phone'])
            ->whereNotNull('verified_at')->orderByDesc('verified_at')->orderByDesc('id')->value('value');
        $code = Catalog::posCode($voucher->pos_number);
        $queued = $branch->phone_verified && $branch->phone;
        if ($queued) {
            $this->outbox->message('intent:'.$id, 'shop_verification', $branch->phone, [
                'name' => DB::table('users')->where('id', $voucher->user_id)->value('name') ?: 'Customer',
                'phone' => $phone ?: ($voucher->phone_unverified ? $voucher->phone_unverified.' (unverified)' : 'phone unavailable'),
                'amount' => $this->amount($totals->partnerPayable),'intentId' => $id,'posCode' => $code,
            ]);
        }
        return [
            'pos_code' => $code, 'customer_phone' => $phone ?: ($voucher->phone_unverified ?: null),
            'phone_verified' => (bool)$phone, 'sms' => $queued ? 'queued' : 'unavailable',
        ];
    }

    public function receipt(object $voucher, object $branch, object $redemption): void
    {
        $discount = $this->amount($redemption->discount_poisha);
        if ($voucher->source === 'upmind') {
            // Bind events to the receiver approved at intake. Never export historical test events.
            $target = $voucher->upmind_callback_target ?? null;
            $this->outbox->enqueue('redemption:'.$redemption->id, 'upmind', [
                ...($target ? ['_destination' => $target] : []),
                'event' => 'voucher.redeemed','invoiceNumber' => $voucher->invoice_number,
                'validatedCode' => hash_hmac('sha256', $voucher->invoice_number.':'.$voucher->signed_email, (string)config('campaign.upmind_key')),
                'voucher' => ['offer' => $voucher->offer],
                'redemption' => [
                    'reference' => $redemption->reference,
                    'redeemedAt' => CarbonImmutable::parse($redemption->created_at, 'UTC')->format('Y-m-d\TH:i:s.v\Z'),
                    'cafe' => $branch->partner_name,'branch' => $branch->name,'branchCode' => $branch->code,
                    'currency' => 'BDT','billAmount' => $this->amount($redemption->bill_poisha),
                    'discountAmount' => $discount,'customerPaid' => $this->amount($redemption->due_poisha),
                ],
            ]);
        }
        $email = DB::table('users')->where('id', $voucher->user_id)->value('email');
        $this->outbox->message('success:'.$redemption->id, 'redemption_success', $email, [
            'amount' => $discount, 'url' => rtrim(config('app.url'), '/').'/dashboard?receipt='.$redemption->id,
        ]);
    }
}
