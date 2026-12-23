<?php

declare(strict_types=1);

namespace App\Services\Finance;

use App\Services\Auth\Access;
use App\Services\Counter\TestOutbox;
use Carbon\CarbonImmutable;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class Payouts
{
    public function __construct(private Evidence $files, private TestOutbox $outbox)
    {
    }

    public function eligible(): array
    {
        return DB::table('settlement_entries as s')->join('redemptions as r', 'r.id', '=', 's.redemption_id')
            ->join('partners as p', 'p.id', '=', 'r.partner_id')->leftJoin('payout_items as i', 'i.redemption_id', '=', 'r.id')
            ->where('s.receipt_approved', 1)->whereNull('i.redemption_id')
            ->selectRaw('r.id,r.reference,DATE(r.created_at + INTERVAL 6 HOUR) AS visit_date,
                r.partner_id,p.name AS partner,r.bill_poisha,r.due_poisha,s.payable_poisha')
            ->orderBy('r.created_at')->orderBy('r.id')->get()->all();
    }

    public function reserve(string $actor, string $partner, array $ids): string
    {
        $ids = array_unique(array_map('strtolower', $ids));
        sort($ids, SORT_STRING);
        return DB::transaction(function () use ($actor, $partner, $ids) {
            $batch = (string) Str::uuid();
            $items = [];
            // Always lock settlement rows in the same order as cancellation.
            foreach ($ids as $id) {
                $entry = DB::table('settlement_entries as s')->join('redemptions as r', 'r.id', '=', 's.redemption_id')
                    ->where(['s.redemption_id' => $id, 'r.partner_id' => $partner])->lockForUpdate()->first(['s.*']);
                if (!$entry || !$entry->receipt_approved) {
                    Access::reject(409, 'receipt_required', 'All rows must belong to this partner and have approved receipts.');
                }
                if (DB::table('payout_items')->where('redemption_id', $id)->exists()) {
                    Access::reject(409, 'already_allocated', 'A row is already reserved.');
                }
                $items[] = ['redemption_id' => $id, 'batch_id' => $batch, 'amount_poisha' => $entry->payable_poisha];
            }
            DB::table('payout_batches')->insert(['id' => $batch, 'partner_id' => $partner]);
            DB::table('payout_items')->insert($items);
            Access::audit($actor, 'payout.reserved', $batch, ['redemptionIds' => $ids]);
            return $batch;
        }, 3);
    }

    public function change(string $actor, string $id, array $data): void
    {
        DB::transaction(function () use ($actor, $id, $data) {
            $batch = DB::table('payout_batches')->lockForUpdate()->find($id)
                ?? Access::reject(404, 'not_found', 'Batch not found.');
            $cancel = $data['action'] === 'cancel';
            if ($batch->state !== 'reserved' && !($cancel && $batch->state === 'approved')) {
                Access::reject(409, 'invalid_state', 'Refresh the batch before continuing.');
            }
            if ($cancel) {
                $items = DB::table('payout_items')->where('batch_id', $id);
                foreach ($items->orderBy('redemption_id')->pluck('redemption_id') as $visit) {
                    DB::table('settlement_entries')->where('redemption_id', $visit)->lockForUpdate()->first();
                }
                DB::table('payout_items')->where('batch_id', $id)->delete();
            }
            DB::table('payout_batches')->where('id', $id)->update(['state' => $cancel ? 'cancelled' : 'approved']);
            Access::audit($actor, 'payout.'.$data['action'], $id, $data);
        }, 3);
    }

    public function pay(string $actor, string $id, array $data, UploadedFile $image): void
    {
        Access::limit('proof:'.$actor, 60, 3600);
        try {
            $this->files->store('proofs', $image, function ($key, $filename) use ($actor, $id, $data) {
                $batch = DB::table('payout_batches')->lockForUpdate()->find($id);
                if ($batch?->state !== 'approved') {
                    Access::reject(409, 'invalid_state', 'Only an approved batch can be paid.');
                }
                $date = $data['transferDate'];
                $first = CarbonImmutable::parse($batch->created_at, 'UTC')->setTimezone('Asia/Dhaka')->toDateString();
                if ($date < $first || $date > CarbonImmutable::now('Asia/Dhaka')->toDateString()) {
                    Access::reject(422, 'invalid_date', 'Choose a Bangladesh date between batch creation and today.');
                }
                $transfer = ['method' => $data['method'], 'external_reference' => $data['reference']];
                DB::table('payment_proofs')->insert($transfer + [
                    'batch_id' => $id, 'transfer_date' => $date, 'filename' => $filename, 'recorded_by' => $actor,
                ]);
                DB::table('payout_batches')->where('id', $id)->update($transfer + [
                    'state' => 'paid', 'paid_at' => DB::raw('UTC_TIMESTAMP(3)'),
                ]);
                $recipients = DB::table('payout_items as i')->join('redemptions as r', 'r.id', '=', 'i.redemption_id')
                    ->join('memberships as m', 'm.outlet_id', '=', 'r.outlet_id')->join('users as u', 'u.id', '=', 'm.user_id')
                    ->where(['i.batch_id' => $id, 'u.role' => 'partner'])->distinct()->get(['u.id', 'u.email']);
                foreach ($recipients as $recipient) {
                    $this->outbox->message("statement:$id:$recipient->id", 'payout_statement', $recipient->email, [
                        'url' => rtrim(config('app.url'), '/').'/dashboard',
                    ]);
                }
                Access::audit($actor, 'payout.record_test_payment', $id, ['reason' => $data['reason'], 'transferDate' => $date]);
            });
        } catch (UniqueConstraintViolationException) {
            Access::reject(409, 'duplicate_transfer', 'Transfer already recorded. Reconcile before retrying.');
        }
    }

    public function adjust(string $actor, string $visit, array $data): void
    {
        try {
            DB::transaction(function () use ($actor, $visit, $data) {
                $item = DB::table('payout_items as i')->join('payout_batches as b', 'b.id', '=', 'i.batch_id')
                    ->where('i.redemption_id', $visit)->lockForUpdate()->first(['b.state', 'i.amount_poisha']);
                if ($item?->state !== 'paid') {
                    Access::reject(409, 'invalid_state', 'Adjustments require a paid redemption.');
                }
                if (DB::table('settlement_adjustments')->where('id', $data['key'])->exists()) {
                    Access::reject(409, 'duplicate', 'Adjustment already recorded.');
                }
                $previous = DB::table('settlement_adjustments')->where('redemption_id', $visit)->sum('delta_poisha');
                if ($item->amount_poisha + (int) $previous + $data['delta'] < 0) {
                    Access::reject(422, 'invalid_amount', 'The adjusted total cannot be negative.');
                }
                DB::table('settlement_adjustments')->insert([
                    'id' => $data['key'], 'redemption_id' => $visit, 'actor_id' => $actor,
                    'delta_poisha' => $data['delta'], 'reason' => $data['reason'],
                ]);
                Access::audit($actor, 'settlement.adjusted', $visit, $data);
            }, 3);
        } catch (UniqueConstraintViolationException) {
            Access::reject(409, 'duplicate', 'Adjustment already recorded.');
        }
    }
}
