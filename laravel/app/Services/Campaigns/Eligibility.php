<?php

declare(strict_types=1);

namespace App\Services\Campaigns;

use Brick\Math\BigInteger;

final class Eligibility
{
    public const ATTESTED_MINIMUM = 1500;

    // Only for independent, trusted evidence. A v1 submission supplies none of these amounts.
    public function payment(
        ?int $minor,
        ?string $currency,
        ?bool $paid,
        int $minimum = self::ATTESTED_MINIMUM,
        ?int $rateNumerator = null,
        ?int $rateDenominator = null
    ): string {
        if ($paid === false || ($minor !== null && $minor <= 0)) {
            return 'ineligible';
        }
        if ($paid === null || $minor === null || $minimum < self::ATTESTED_MINIMUM) {
            return 'review';
        }
        if ($currency === 'USD') {
            return $minor > $minimum ? 'eligible' : 'ineligible';
        }
        if ($currency !== 'BDT' || $rateNumerator < 1 || $rateDenominator < 1) {
            return 'review';
        }
        $amount = BigInteger::of($minor)->multipliedBy($rateDenominator);
        $threshold = BigInteger::of($minimum)->multipliedBy($rateNumerator);
        return $amount->isGreaterThan($threshold) ? 'eligible' : 'ineligible';
    }

    public static function attested(object $invoice): bool
    {
        return $invoice->state === 'pending_review' && $invoice->eligibility === 'upstream_attested'
            && in_array($invoice->reason, ['staff_review','no_auto_campaign'], true);
    }
}
