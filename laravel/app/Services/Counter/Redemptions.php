<?php

declare(strict_types=1);

namespace App\Services\Counter;

use App\Models\CampaignUser;
use App\Services\Auth\Access;
use App\Services\Campaigns\Catalog;
use App\Services\Settlement;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class Redemptions
{
    public function __construct(private RedemptionMessages $messages, private BranchPin $pins)
    {
    }

    public static function bill(string $text): int
    {
        if (!preg_match('/^(0|[1-9][0-9]{0,8})(?:\.([0-9]{1,2}))?$/D', $text, $parts)) {
            Access::reject(422, 'invalid_bill', 'Enter a positive bill with at most two decimal places.');
        }
        $poisha = (int)$parts[1] * 100 + (int)str_pad($parts[2] ?? '', 2, '0');
        return $poisha ?: Access::reject(422, 'invalid_bill', 'Enter a positive bill.');
    }

    private function testGrant(object $voucher): bool
    {
        return $voucher->source === 'manual' && str_starts_with($voucher->invoice_number, 'TEST:');
    }

    private function acknowledgement(object $voucher): string
    {
        $text = $this->testGrant($voucher) ? "Test grant $voucher->invoice_number."
            : "I understand and agree that once this voucher is redeemed, hosting.com invoice $voucher->invoice_number will become non-refundable.";
        return $text.' I also understand that this voucher can only be used once, and any unused balance will be forfeited.';
    }

    private function voucher(string $id): object
    {
        return DB::table('vouchers as v')->join('invoice_requests as r', 'r.id', '=', 'v.request_id')
            ->where('v.id', $id)->lockForUpdate()->first(['v.*','r.invoice_number','r.phone_unverified','r.signed_email','r.upmind_callback_target','r.paid_usd_cents'])
            ?? Access::reject(409, 'unavailable', 'Voucher unavailable.');
    }

    private function branch(object $voucher, string $id): object
    {
        // The issued voucher's branch snapshot governs redemption after campaign edits.
        return DB::table('voucher_outlets as vo')->join('outlets as o', 'o.id', '=', 'vo.outlet_id')
            ->join('partners as p', 'p.id', '=', 'o.partner_id')
            ->where(['vo.voucher_id' => $voucher->id,'o.id' => $id,'o.active' => 1,'o.archived' => 0,'p.archived' => 0])
            ->sharedLock()->first(['o.*','p.name as partner_name'])
            ?? Access::reject(409, 'unavailable', 'Branch unavailable for this voucher.');
    }

    private function totals(object $voucher, int $bill): Settlement
    {
        $totals = new Settlement($bill, $voucher->face_poisha, $voucher->percent_bps);
        if (!$totals->partnerPayable) {
            Access::reject(422, 'bill_too_small', 'This bill is too small for a one-poisha discount.');
        }
        return $totals;
    }

    public function create(string $customer, array $input): array
    {
        if (!$input['acknowledged']) {
            Access::reject(422, 'acknowledgement_required', 'Confirm the invoice terms before continuing.');
        }
        $bill = self::bill($input['bill']);
        return DB::transaction(function () use ($customer, $input, $bill) {
            $voucher = $this->voucher($input['voucherId']);
            if ($voucher->user_id !== $customer || $voucher->state !== 'available') {
                Access::reject(409, 'unavailable', 'Voucher unavailable.');
            }
            $branch = $this->branch($voucher, $input['outletId']);
            if (!DB::table('vouchers')->where('id', $voucher->id)->whereRaw('expires_at>UTC_TIMESTAMP(3)')->exists()) {
                Access::reject(409, 'unavailable', 'Voucher expired.');
            }
            $totals = $this->totals($voucher, $bill);
            $acknowledgement = $this->acknowledgement($voucher);
            $id = (string)Str::uuid();
            $intents = DB::table('redemption_intents');
            (clone $intents)->where('voucher_id', $voucher->id)->whereRaw('expires_at>UTC_TIMESTAMP(3)')
                ->update(['expires_at' => DB::raw('UTC_TIMESTAMP(3)')]);
            $intents->insert([
                'id' => $id, 'user_id' => $customer,'voucher_id' => $voucher->id,'outlet_id' => $branch->id,
                'bill_poisha' => $bill,'terms_version' => $voucher->terms_version,'acknowledgement' => $acknowledgement,
                'expires_at' => DB::raw('UTC_TIMESTAMP(3) + INTERVAL 5 MINUTE'),
            ]);
            $expires = $intents->where('id', $id)->value('expires_at');
            return [
                'id' => $id,'acknowledgement' => $acknowledgement,
                'totals' => ['bill' => $bill,'faceConsumed' => $voucher->face_poisha] + (array)$totals,
                'expiresAt' => Catalog::dates(['expires_at' => $expires])['expires_at'],
            ] + $this->messages->notifyShop($id, $voucher, $branch, $totals);
        }, 3);
    }

    private function authorize(CampaignUser $actor, object $intent): void
    {
        if ($actor->role === 'partner') {
            $access = DB::table('memberships')->where(['user_id' => $actor->id,'outlet_id' => $intent->outlet_id])
                ->sharedLock()->first();
            if (!$access && in_array($intent->outlet_id, $actor->directoryBranches, true)) {
                $current = \App\Services\Auth\PartnerDirectory::resolve(\Illuminate\Support\Str::after($actor->email, 'tel:'), true);
                $access = in_array($intent->outlet_id, $current['branches'] ?? [], true);
            }
            if (!$access) {
                Access::reject(403, 'forbidden', 'Branch access denied.');
            }
        } elseif ($actor->role !== 'customer' || $intent->user_id !== $actor->id) {
            Access::reject(403, 'forbidden', 'Access denied.');
        }
    }

    public function confirm(CampaignUser $actor, string $id, string $key, #[\SensitiveParameter] ?string $pin): array
    {
        $lookup = DB::table('redemption_intents')->where('id', $id)->first()
            ?? Access::reject(404, 'not_found', 'Intent not found.');
        $this->authorize($actor, $lookup);
        Access::limit('pin:outlet:'.$lookup->outlet_id, 30);
        try {
            return DB::transaction(function () use ($actor, $id, $lookup, $key, $pin) {
                // Match intent creation's lock order. Competing approvals serialize on the voucher.
                $voucher = $this->voucher($lookup->voucher_id);
                $intent = DB::table('redemption_intents')->where('id', $id)->lockForUpdate()->first()
                    ?? Access::reject(404, 'not_found', 'Intent not found.');
                $this->authorize($actor, $intent);
                $prior = DB::table('redemptions')->where('idempotency_key', $key)->first();
                if ($prior) {
                    if ($prior->intent_id !== $intent->id) {
                        Access::reject(409, 'idempotency_conflict', 'This key belongs to another confirmation.');
                    }
                    return $this->result($prior, $voucher);
                }
                if ($voucher->state !== 'available' || $voucher->id !== $intent->voucher_id
                    || $voucher->user_id !== $intent->user_id || $voucher->terms_version !== $intent->terms_version
                    || $intent->acknowledgement !== $this->acknowledgement($voucher)) {
                    Access::reject(409, 'unavailable', 'Voucher or confirmation unavailable.');
                }
                $branch = $this->branch($voucher, $intent->outlet_id);
                if ($actor->role === 'customer' && !$this->pins->matches($pin, $branch->pin_hash)) {
                    Access::reject(403, 'invalid_pin', 'Branch approval failed.');
                }
                return $this->commit($actor, $voucher, $intent, $branch, $key);
            }, 3);
        } catch (UniqueConstraintViolationException $error) {
            if (str_contains($error->getMessage(), 'idempotency_key')) {
                Access::reject(409, 'idempotency_conflict', 'This key belongs to another confirmation.');
            }
            throw $error;
        }
    }

    private function commit(CampaignUser $actor, object $voucher, object $intent, object $branch, string $key): array
    {
        $totals = $this->totals($voucher, $intent->bill_poisha);
        $changed = DB::update("UPDATE vouchers v JOIN redemption_intents i ON i.voucher_id=v.id
            SET v.state='redeemed' WHERE v.id=? AND i.id=? AND v.state='available'
            AND v.expires_at>UTC_TIMESTAMP(3) AND i.expires_at>UTC_TIMESTAMP(3)", [$voucher->id,$intent->id]);
        if (!$changed) {
            Access::reject(409, 'unavailable', 'Voucher or confirmation has expired or is unavailable.');
        }
        $id = (string)Str::uuid();
        DB::table('redemptions')->insert([
            'id' => $id,'reference' => 'HC-'.strtoupper((string)Str::uuid()),'idempotency_key' => $key,
            'voucher_id' => $voucher->id,'intent_id' => $intent->id,'outlet_id' => $branch->id,
            'partner_id' => $branch->partner_id,'user_id' => $intent->user_id,'bill_poisha' => $intent->bill_poisha,
            'discount_poisha' => $totals->partnerPayable,'due_poisha' => $totals->customerPays,
            'forfeited_poisha' => $totals->forfeited,'invoice_policy_flag' => !$this->testGrant($voucher),
        ]);
        DB::table('settlement_entries')->insert([
            'id' => (string)Str::uuid(),'redemption_id' => $id,'payable_poisha' => $totals->partnerPayable,'receipt_approved' => false,
        ]);
        $record = DB::table('redemptions')->where('id', $id)->first();
        $this->messages->receipt($voucher, $branch, $record);
        Access::audit($actor->id, 'voucher.redeemed', $id, ['intentId' => $intent->id]);
        return $this->result($record, $voucher);
    }

    private function result(object $row, object $voucher): array
    {
        return Catalog::dates((array)$row) + ['pos_code' => Catalog::posCode($voucher->pos_number)];
    }
}
