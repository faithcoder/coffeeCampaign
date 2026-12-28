<?php

declare(strict_types=1);

use Illuminate\Foundation\Testing\TestCase;

final class ProbeTest extends TestCase
{
    public function testViteEntryHasFreshNonceAndCannotBeCached(): void
    {
        $previous = null;
        $this->get('/dashboard')->assertStatus(302)->assertHeader('Location', '/');
        $this->get('/dashboard?receipt=abc')->assertStatus(302)->assertHeader('Location', '/?receipt=abc');
        foreach (['/', '/staff', '/partner'] as $path) {
            $response = $this->get($path)->assertOk();
            self::assertStringContainsString('no-store', $response->headers->get('Cache-Control'));
            self::assertSame(1, preg_match('~<script nonce="([A-Za-z0-9+/]{32})"[^>]+src="/assets/index-[A-Za-z0-9_-]+[.]js"~', $response->getContent(), $matches));
            $policy = $response->headers->get('Content-Security-Policy');
            self::assertStringContainsString("script-src 'nonce-{$matches[1]}' 'strict-dynamic'; script-src-attr 'none'", $policy);
            self::assertNotSame($previous, $matches[1]);
            $previous = $matches[1];
        }
    }

    public function testHealthMatchesCurrentApi(): void
    {
        $this->getJson('/api/health')->assertOk()->assertExactJson([
            'status' => 'ok', 'mode' => 'test', 'milestone' => 'development', 'liveEnabled' => false,
        ]);
    }

    public function testProductionDatabaseIsRejected(): void
    {
        config(['database.default' => 'mariadb', 'database.connections.mariadb.database' => 'coffee_production']);
        $this->getJson('/api/ready')->assertStatus(503)->assertExactJson(['status' => 'unavailable']);
    }

    public function testLiveModeIsRejected(): void
    {
        config(['campaign.mode' => 'live', 'database.connections.mysql.database' => 'coffee_test']);
        $this->getJson('/api/ready')->assertStatus(503)->assertExactJson(['status' => 'unavailable']);
    }

    public function testPrivateStorageIsNotRouted(): void
    {
        $this->getJson('/storage/receipts/example.jpg')->assertNotFound();
    }
}
