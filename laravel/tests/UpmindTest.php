<?php

declare(strict_types=1);

use App\Services\Campaigns\Upmind;
use Illuminate\Foundation\Testing\TestCase;
use Illuminate\Support\Facades\Http;

final class UpmindTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        config(['campaign.intake' => true, 'campaign.email_owner' => 'app', 'campaign.mail_suppressed' => true,
            'campaign.upmind_key' => bin2hex(random_bytes(32)), 'campaign.callback_enabled' => true,
            'campaign.callback_key' => bin2hex(random_bytes(32)), 'campaign.callback_url' => 'https://receiver.example.org/coffee']);
        Http::preventStrayRequests();
    }

    public function testInvoiceSubmissionIsPostOnly(): void
    {
        $this->getJson('/api/integrations/upmind/v2/rule')->assertNotFound();
        $this->getJson('/api/integrations/upmind/v2/vouchers')->assertStatus(405);
    }

    public function testRequiresConfirmation(): void
    {
        config(['campaign.mail_suppressed' => false]);
        $this->expectException(RuntimeException::class);
        Upmind::validateConfig();
    }

    public function testRefusesInternalKey(): void
    {
        config(['campaign.signing' => config('campaign.upmind_key')]);
        $this->expectException(RuntimeException::class);
        Upmind::validateConfig();
    }

    public function testCallbackIsSignedAndBoundToDestination(): void
    {
        Http::fake(['https://receiver.example.org/coffee' => Http::sequence()->pushStatus(500)->pushStatus(204)]);
        $payload = ['_destination' => Upmind::target(), 'event' => 'voucher.redeemed',
            'redemption' => ['reference' => 'R-123', 'billAmount' => '400.00']];
        self::assertSame(500, Upmind::deliver($payload));
        self::assertSame(204, Upmind::deliver($payload));
        config(['campaign.callback_url' => 'https://other.example.org/coffee']);
        self::assertSame(0, Upmind::deliver($payload));
        Http::assertSentCount(2);
        foreach (Http::recorded() as [$request]) {
            self::assertSame('R-123', $request->data()['redemption']['reference']);
            self::assertArrayNotHasKey('_destination', $request->data());
            $input = $request->header('X-Campaign-Timestamp')[0]."\n".$request->body();
            self::assertSame(hash_hmac('sha256', $input, config('campaign.callback_key')), $request->header('X-Campaign-Signature')[0]);
        }
    }
}
