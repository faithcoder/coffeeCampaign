<?php

declare(strict_types=1);

use App\Services\Auth\ClientAddress;
use App\Services\Counter\BranchPin;
use Illuminate\Foundation\Testing\TestCase;

final class EnhanceTest extends TestCase
{
    public function testNativeBranchPinDoesNotRequireLegacyTools(): void
    {
        $this->app['env'] = 'enhance';
        config(['campaign.legacy' => false]);
        $pins = new BranchPin();
        $hash = $pins->encode('123456');
        self::assertStringStartsWith('$argon2id$', $hash);
        self::assertTrue($pins->matches('123456', $hash));
        self::assertFalse($pins->matches('123457', $hash));
        self::assertFalse($pins->matches('', $hash));
    }

    public function testNoImplicitProxyTrust(): void
    {
        $ip = new ClientAddress();
        self::assertTrue($ip->validRanges('127.0.0.1/32, 2001:db8::/32'));
        foreach (['', '0.0.0.0/0', '::/0', '10.0.0.0/8, *', '192.168.1.1/33'] as $bad) {
            self::assertFalse($ip->validRanges($bad));
        }
    }

    public function testDirectRequiresExplicitSelectionAndNoTrustList(): void
    {
        $addresses = new ClientAddress();
        config(['campaign.proxies' => '', 'campaign.ip_mode' => 'proxy']);
        self::assertFalse($addresses->validConfiguration());
        config(['campaign.ip_mode' => 'direct']);
        self::assertTrue($addresses->validConfiguration());
        $request = \Illuminate\Http\Request::create('/', 'GET', [], [], [], [
            'REMOTE_ADDR' => '::ffff:192.0.2.2', 'HTTP_X_FORWARDED_FOR' => '203.0.113.4',
            'HTTP_CF_CONNECTING_IP' => '198.51.100.1', 'HTTP_FORWARDED' => 'for=192.0.2.55',
        ]);
        self::assertSame('192.0.2.2', $addresses->fromRequest($request));
        config(['campaign.proxies' => '192.0.2.2/32']);
        self::assertFalse($addresses->validConfiguration());
        self::assertSame('192.0.2.2', $addresses->fromRequest($request));
        config(['campaign.ip_mode' => 'typo']);
        self::assertFalse($addresses->validConfiguration());
        config(['campaign.ip_mode' => 'proxy']);
        self::assertTrue($addresses->validConfiguration());
        self::assertSame('203.0.113.4', $addresses->fromRequest($request));
    }

    public function testHostedCommandsRejectOtherEnvironments(): void
    {
        $this->artisan('campaign:init-test coffee_test')->assertExitCode(1);
        $this->artisan('campaign:test-inbox --no-interaction')->assertExitCode(1);
    }

    public function testFrontendDoesNotCapturePrivatePathsOrApiErrors(): void
    {
        foreach (['/api/unknown', '/assets/not-a-bundle.php', '/assets/.env', '/receipts/a.jpg', '/vendor/autoload.php'] as $url) {
            $this->get($url)->assertNotFound();
        }
        $this->post('/dashboard')->assertStatus(405);
    }
}
