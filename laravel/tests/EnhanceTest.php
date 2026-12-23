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
