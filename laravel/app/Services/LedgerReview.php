<?php

declare(strict_types=1);

namespace App\Services;

use App\Models\Redemption;
use RuntimeException;

final class LedgerReview
{
    public function verify(): int
    {
        $rows = Redemption::query()
            ->leftJoin('vouchers as v', 'v.id', '=', 'redemptions.voucher_id')
            ->leftJoin('settlement_entries as s', 's.redemption_id', '=', 'redemptions.id')
            ->select([
                'redemptions.id', 'bill_poisha', 'discount_poisha', 'due_poisha',
                'forfeited_poisha', 'v.face_poisha', 'v.percent_bps', 'v.state',
                's.payable_poisha',
            ])->lazyById(500, 'redemptions.id', 'id');

        $count = 0;
        foreach ($rows as $row) {
            $expected = new Settlement(
                (int) $row->bill_poisha,
                (int) $row->face_poisha,
                $row->percent_bps === null ? null : (int) $row->percent_bps,
            );
            if ($row->state !== 'redeemed' || $row->payable_poisha === null
                || (int) $row->payable_poisha !== $expected->partnerPayable
                || (int) $row->discount_poisha !== $expected->partnerPayable
                || (int) $row->due_poisha !== $expected->customerPays
                || (int) $row->forfeited_poisha !== $expected->forfeited) {
                throw new RuntimeException('Redemption and original settlement disagree.');
            }
            $count++;
        }

        return $count;
    }
}
