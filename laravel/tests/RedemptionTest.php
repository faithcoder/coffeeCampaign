<?php

declare(strict_types=1);

use App\Services\Campaigns\Catalog;
use App\Services\Counter\Redemptions;
use Illuminate\Foundation\Testing\TestCase;
use Illuminate\Http\Exceptions\HttpResponseException;
use PHPUnit\Framework\Attributes\DataProvider;

final class RedemptionTest extends TestCase
{
    public function testBillUsesExactPoisha(): void
    {
        self::assertSame(1, Redemptions::bill('0.01'));
        self::assertSame(40010, Redemptions::bill('400.1'));
        self::assertSame(99999999999, Redemptions::bill('999999999.99'));
    }

    public static function invalidAmounts(): iterable
    {
        foreach (['0', '0.00', '-1', '1.001', '2e4', '1000000000', '12,300'] as $bill) {
            yield [$bill];
        }
    }

    #[DataProvider('invalidAmounts')]
    public function testDoesNotRoundOrCoerceInvalidAmounts(string $bill): void
    {
        $this->expectException(HttpResponseException::class);
        Redemptions::bill($bill);
    }

    public function testPosCodesStayUniqueAcrossPaddingBoundary(): void
    {
        self::assertSame('HC-0001', Catalog::posCode(1));
        self::assertSame('HC-ZZZZ', Catalog::posCode(36 ** 4 - 1));
        self::assertSame('HC-10000', Catalog::posCode(36 ** 4));
    }
}
