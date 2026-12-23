<?php

declare(strict_types=1);

use App\Services\Auth\ClientAddress;
use App\Services\Auth\Contacts;
use App\Services\Auth\Sessions;
use Illuminate\Foundation\Testing\TestCase;
use Illuminate\Http\Request;
use PHPUnit\Framework\Attributes\DataProvider;

final class AuthTest extends TestCase
{
    public function testWritesAreOptIn(): void
    {
        config(['campaign.auth' => false]);
        $this->postJson('/api/auth/request', ['email' => 'demo@example.test'])->assertStatus(503)->assertJsonPath('error', 'not_configured');
        $this->getJson('/api/me')->assertStatus(503);
    }

    public function testRejectsCrossSiteLoginBeforeAccessingDatabase(): void
    {
        config(['campaign.auth' => true,'campaign.signing' => str_repeat('x', 32),'campaign.encryption' => str_repeat('a', 64)]);
        $this->postJson('/api/auth/verify', [], ['Origin' => 'https://other.example.test'])->assertForbidden();
    }

    public function testLocalAdminCannotBeEnabledInStaging(): void
    {
        $this->app['env'] = 'staging';
        config(['campaign.demo' => true]);
        self::assertFalse((new Sessions())->localAllowed(Request::create('/api/auth/local-admin')));
    }

    public function testNormalizesMobileNumbers(): void
    {
        foreach (['01700-000000','8801700000000','+8801700000000'] as $phone) {
            self::assertSame('+8801700000000', Contacts::phone($phone));
        }
    }

    public static function addresses(): iterable
    {
        yield 'direct spoof' => ['192.0.2.3','203.0.113.1','127.0.0.1/32','192.0.2.3'];
        yield 'multiple proxies' => ['127.0.0.1','1.2.3.4, 192.0.2.3, 10.0.0.1','127.0.0.1/32,10.0.0.0/8','192.0.2.3'];
        yield 'second visitor' => ['127.0.0.1','192.0.2.4, 10.0.0.1','127.0.0.1/32,10.0.0.0/8','192.0.2.4'];
        yield 'mapped peer' => ['::ffff:127.0.0.1','2001:db8::7','127.0.0.1/32','2001:db8::7'];
        yield 'invalid hop' => ['127.0.0.1','bad','127.0.0.1/32','127.0.0.1'];
        yield 'empty ranges' => ['127.0.0.1','192.0.2.2','','127.0.0.1'];
        yield 'blanket trust rejected' => ['127.0.0.1','192.0.2.2','0.0.0.0/0','127.0.0.1'];
    }

    #[DataProvider('addresses')]
    public function testProxyChain(string $peer, string $chain, string $ranges, string $expected): void
    {
        self::assertSame($expected, (new ClientAddress())->resolve($peer, $chain, $ranges));
    }
}
