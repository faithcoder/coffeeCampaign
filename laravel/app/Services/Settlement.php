<?php

declare(strict_types=1);

namespace App\Services;

use InvalidArgumentException;

final readonly class Settlement
{
    public int $partnerPayable;
    public int $customerPays;
    public int $forfeited;

    /** Amounts are integer poisha. Percentages use basis points. */
    public function __construct(int $bill, int $face, ?int $basisPoints = null)
    {
        $rate = $basisPoints ?? 10000;
        if ($bill < 1 || $face < 1 || $rate < 1 || $rate > 10000) {
            throw new InvalidArgumentException('Invalid bill, face value or percentage.');
        }

        // Split before multiplying so intermediate values stay within integer range.
        $discount = intdiv($bill, 10000) * $rate + intdiv(($bill % 10000) * $rate, 10000);
        $this->partnerPayable = min($face, $discount);
        $this->customerPays = $bill - $this->partnerPayable;
        $this->forfeited = $face - $this->partnerPayable;
    }
}
