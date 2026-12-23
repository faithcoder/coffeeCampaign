<?php

declare(strict_types=1);

use App\Services\Delivery\Credentials;
use App\Services\Delivery\ProviderCheck;
use App\Services\Delivery\Templates;
use Illuminate\Foundation\Testing\TestCase;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Facades\Http;
use PHPUnit\Framework\Attributes\DataProvider;

final class DeliveryTest extends TestCase
{
    public static function invalidTemplates(): iterable
    {
        foreach (['Missing', '{url}', '{{code}}', '{code} {code}', '{code}{bad}', '{code}}'] as $body) {
            yield [$body];
        }
    }

    #[DataProvider('invalidTemplates')]
    public function testRejectsWrongPlaceholders(string $body): void
    {
        $this->expectException(HttpResponseException::class);
        (new Templates())->render('email_login', $body);
    }

    public function testSubstitutionDoesNotInterpretCustomerText(): void
    {
        $data = ['name' => '{phone}', 'phone' => '01700000000', 'amount' => '400.00', 'posCode' => 'HC-7K4M'];
        self::assertSame(
            '{phone} 01700000000 400.00 POS voucher HC-7K4M.',
            (new Templates())->render('shop_verification', '{name} {phone} {amount}', $data)
        );
    }

    public function testWorkerDisabledWithoutOptIn(): void
    {
        config(['campaign.worker' => false]);
        $this->artisan('campaign:deliver')->assertFailed();
    }

    public function testProviderChecksAreRestrictedToStaging(): void
    {
        config(['campaign.checks.email' => true, 'campaign.checks.sms' => true]);
        $check = new ProviderCheck(new Credentials());
        self::assertFalse($check->enabled('email'));
        self::assertFalse($check->enabled('sms'));
    }

    public function testSmsCheckUsesFixedBalanceEndpointAndSendsNoMessage(): void
    {
        Http::preventStrayRequests();
        Http::fake(['https://bulksmsbd.net/api/getBalanceApi' => Http::response(['balance' => '42.50'])]);
        $probe = new ProviderCheck(new Credentials());
        $method = new ReflectionMethod($probe, 'balance');
        self::assertSame('Balance 42.50', $method->invoke($probe, 'fixture'));
        Http::assertSent(fn ($request) => $request->method() === 'POST' && $request->data() === ['api_key' => 'fixture']);
    }
}
