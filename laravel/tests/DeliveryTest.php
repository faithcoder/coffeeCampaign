<?php

declare(strict_types=1);

use App\Services\Delivery\Credentials;
use App\Services\Delivery\DeliveryPolicy;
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

    public function testHostedRecipientScopesAndLocalIsolation(): void
    {
        $this->app['env'] = 'enhance';
        config(['app.url' => 'https://campaign.eyhost.top', 'app.debug' => false, 'campaign.mode' => 'test',
            'campaign.checks.sms' => true, 'campaign.checks.email' => true,
            'campaign.recipients.email' => 'one@example.org', 'campaign.recipients.sms' => '01712345678']);
        self::assertTrue(DeliveryPolicy::allowed('email', 'One@example.org'));
        self::assertFalse(DeliveryPolicy::allowed('email', 'two@example.org'));
        self::assertTrue(DeliveryPolicy::allowed('sms', '+8801712345678'));
        self::assertFalse(DeliveryPolicy::allowed('sms', '01712345679'));
        config(['campaign.recipients.email' => '*', 'campaign.recipients.sms' => '8801*']);
        self::assertTrue(DeliveryPolicy::allowed('sms', '01912345679'));
        self::assertFalse(DeliveryPolicy::allowed('sms', '01212345679'));
        self::assertFalse(DeliveryPolicy::allowed('email', 'two@example.test'));
        self::assertTrue(DeliveryPolicy::allowed('email', 'two@example.org'));
        config(['campaign.checks.sms' => false]);
        self::assertFalse(DeliveryPolicy::allowed('sms', '01912345679'));
    }

    public function testRejectedGatewayResponsesDoNotCountAsDeliveryOrLeakSecrets(): void
    {
        Http::preventStrayRequests();
        Http::fake(['https://bulksmsbd.net/api/*' => Http::response(['response_code' => 1032, 'balance' => 10, 'message' => 'sensitive'])]);
        $provider = new ProviderCheck(new Credentials());
        foreach (['balance' => ['fixture'], 'sms' => ['fixture','sender','8801712345678','message']] as $method => $args) {
            try {
                (new ReflectionMethod($provider, $method))->invoke($provider, ...$args);
                self::fail('Provider rejected the request.');
            } catch (HttpResponseException $e) {
                self::assertSame(422, $e->getResponse()->getStatusCode());
                self::assertStringNotContainsString('sensitive', $e->getResponse()->getContent());
            }
        }
    }
}
