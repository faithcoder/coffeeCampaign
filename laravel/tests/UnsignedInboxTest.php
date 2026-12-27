<?php

declare(strict_types=1);

use App\Services\Campaigns\UnsignedInbox;
use Illuminate\Foundation\Testing\TestCase;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\ValidationException;

final class UnsignedInboxTest extends TestCase
{
    public function testClosedByDefaultAndOutsideTest(): void
    {
        foreach ([[false,'test'],[true,'live']] as [$enabled,$mode]) {
            config(['campaign.intake' => false,'campaign.unsigned_inbox' => $enabled,'campaign.mode' => $mode]);
            $this->postJson('/api/integrations/upmind/v2/vouchers', ['email' => 'client@example.test'])->assertStatus(503);
        }
    }

    public function testEncryptedIsolatedInbox(): void
    {
        config(['app.key' => 'base64:'.base64_encode(random_bytes(32))]);
        $disk = Storage::fake('local');
        $inbox = new UnsignedInbox();
        $row = ['email' => 'client@example.test','customerId' => '123','invoiceNumber' => 'INV-321','amountMinor' => 1600,'currency' => 'USD'];
        $inbox->accept($row + ['validatedCode' => 'ignore','admin' => true,'authenticated' => true]);
        $inbox->accept(array_reverse($row));
        $records = $inbox->records();
        self::assertCount(1, $records);
        self::assertEquals($row, array_diff_key($records[0], ['received' => true]));
        self::assertStringNotContainsString($row['email'], $disk->get('unsigned-inbox.enc'));
        $inbox->accept(['email' => 'another@example.test']);
        self::assertCount(2, $inbox->records());
        $this->travel(8)->days();
        self::assertSame([], $inbox->records());
    }

    public function testPublicPostOnlyWritesToInbox(): void
    {
        config(['app.key' => 'base64:'.base64_encode(random_bytes(32))]);
        config(['campaign.unsigned_inbox' => true,'campaign.mode' => 'test']);
        Storage::fake('local');
        $this->withoutMiddleware(\App\Http\Middleware\CampaignTest::class);
        // Only the two rate limit buckets should touch MariaDB.
        $db = new class () {
            public int $writes = 0;
            public function statement(string $sql, array $args): void
            {
                \PHPUnit\Framework\Assert::assertStringStartsWith('INSERT INTO rate_limits', $sql);
                $this->writes++;
            }
            public function table(string $table): self
            {
                \PHPUnit\Framework\Assert::assertSame('rate_limits', $table);
                return $this;
            }
            public function where(...$args): self
            {
                return $this;
            }
            public function value(string $column): int
            {
                return 1;
            }
        };
        app("validator");
        \Illuminate\Support\Facades\DB::swap($db);
        $path = '/api/integrations/upmind/v2/vouchers';
        $this->postJson($path, ['email' => 'contact@example.test','customerName' => 'Demo'])
            ->assertStatus(202)->assertExactJson(['status' => 'unverified']);
        $this->postJson($path, ['email' => 'small@example.test', 'amountMinor' => 1, 'currency' => 'USD'])
            ->assertStatus(202)->assertExactJson(['status' => 'unverified']);
        config(['campaign.intake' => true, 'campaign.email_owner' => 'app', 'campaign.mail_suppressed' => true,
            'campaign.upmind_key' => bin2hex(random_bytes(32))]);
        $this->postJson($path, ['purpose' => 'customer_sync','email' => 'spoof@example.test'])->assertStatus(401);
        self::assertSame(5, $db->writes);
        self::assertSame('contact@example.test', (new UnsignedInbox())->records()[1]['email']);
    }

    public function testNoFallbackForSignedOrPartialHeaders(): void
    {
        config(['campaign.unsigned_inbox' => true,'campaign.mode' => 'test']);
        $path = '/api/integrations/upmind/v2/vouchers';
        foreach ([['X-Upmind-Signature' => 'invalid'], ['X-Upmind-Timestamp' => '123'],
            ['X-Upmind-Signature' => 'invalid','X-Upmind-Timestamp' => '123']] as $headers) {
            $request = \Illuminate\Http\Request::create($path, 'POST');
            $request->headers->add($headers);
            $route = app('router')->getRoutes()->match($request);
            $request->setRouteResolver(fn () => $route);
            self::assertTrue($request->routeIs('invoice.paid'));
            self::assertFalse(UnsignedInbox::handles($request));
        }
    }

    public function testRejectsMissingEmail(): void
    {
        $this->expectException(ValidationException::class);
        (new UnsignedInbox())->accept(['invoiceNumber' => 'INV-123']);
    }
}
