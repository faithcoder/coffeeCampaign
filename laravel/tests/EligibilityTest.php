<?php

declare(strict_types=1);

use App\Services\Campaigns\Eligibility;
use App\Services\Campaigns\InvoiceIntake;
use Illuminate\Foundation\Testing\TestCase;
use Illuminate\Http\Exceptions\HttpResponseException;
use PHPUnit\Framework\Attributes\DataProvider;

final class EligibilityTest extends TestCase
{
    public static function payments(): iterable
    {
        yield 'exact USD' => [1500,'USD',true,1500,null,null,'ineligible'];
        yield 'above USD' => [1501,'USD',true,1500,null,null,'eligible'];
        yield 'custom minimum' => [2500,'USD',true,2500,null,null,'ineligible'];
        yield 'exact BDT' => [180000,'BDT',true,1500,120,1,'ineligible'];
        yield 'above BDT' => [180001,'BDT',true,1500,120,1,'eligible'];
        yield 'no rounding' => [180001,'BDT',true,1500,120001,1000,'ineligible'];
        yield 'large ratio' => [180001,'BDT',true,1500,120000000000000000,1000000000000000,'eligible'];
        yield 'unpaid' => [9000,'USD',false,1500,null,null,'ineligible'];
        yield 'missing rate' => [999999,'BDT',true,1500,null,null,'review'];
        yield 'missing evidence' => [null,null,null,1500,null,null,'review'];
    }

    #[DataProvider('payments')]
    public function testPayment(?int $amount, ?string $currency, ?bool $paid, int $minimum, ?int $n, ?int $d, string $result): void
    {
        self::assertSame($result, (new Eligibility())->payment($amount, $currency, $paid, $minimum, $n, $d));
    }

    public function testIntakeIsOptInIndependentlyOfBrowserLogin(): void
    {
        config(['campaign.auth' => true,'campaign.intake' => false]);
        $this->postJson('/api/integrations/upmind/vouchers', [])->assertStatus(503)->assertJsonPath('error', 'not_configured');
    }

    public function testOriginalCaseIsSignedAndUnverifiedFinancialFieldsAreIgnored(): void
    {
        $secret = bin2hex(random_bytes(32));
        $input = ['invoiceNumber' => 'MiXeD-123','email' => 'User@example.test','phone' => '01700 000000',
            'paid' => true,'amount' => 9000,'validatedCode' => hash_hmac('sha256', 'MiXeD-123:User@example.test', $secret)];
        $service = app(InvoiceIntake::class);
        $result = $service->validate(json_encode($input), $secret);
        self::assertArrayNotHasKey('amount', $result);
        self::assertArrayNotHasKey('paid', $result);
        self::assertSame('01700000000', $result['phone']);
        $input['email'] = strtolower($input['email']);
        $this->expectException(HttpResponseException::class);
        $service->validate(json_encode($input), $secret);
    }
}
