<?php

declare(strict_types=1);

use App\Services\Settlement;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class SettlementTest extends TestCase
{
    public static function cases(): iterable
    {
        yield 'unused balance' => [40000, null, 40000, 0, 10000];
        yield 'exact bill' => [50000, null, 50000, 0, 0];
        yield 'above face' => [70000, null, 50000, 20000, 0];
        yield 'large bill' => [90000, null, 50000, 40000, 0];
        yield 'round down' => [101, 2500, 25, 76, 49975];
        yield 'percentage cap' => [120000, 5000, 50000, 70000, 0];
        yield 'large integer' => [PHP_INT_MAX, 10000, 50000, PHP_INT_MAX - 50000, 0];
    }

    #[DataProvider('cases')]
    public function testSettlement(int $bill, ?int $rate, int $payable, int $due, int $lost): void
    {
        $result = new Settlement($bill, 50000, $rate);
        self::assertSame($payable, $result->partnerPayable);
        self::assertSame($due, $result->customerPays);
        self::assertSame($lost, $result->forfeited);
    }

    public function testInvalidRateIsRejected(): void
    {
        $this->expectException(InvalidArgumentException::class);
        new Settlement(100, 500, 10001);
    }
}
