<?php

declare(strict_types=1);

use App\Console\Commands\CheckOperations;
use App\Services\Admin\AuditDetail;
use Illuminate\Foundation\Testing\TestCase;
use PHPUnit\Framework\Attributes\DataProvider;

final class AdminTest extends TestCase
{
    public function testAuditDetailsPreserveSafeFieldsAndRemoveCredentialsAtAllDepths(): void
    {
        $data = AuditDetail::read(json_encode([
            'previous' => 'before@example.test', 'reason' => 'Requested change', 'password_hash' => 'private',
            'changes' => [['field' => 'email', 'accessToken' => 'private', 'api-key' => 'private']],
            'headers' => ['Authorization' => 'private', 'Cookie' => 'private'],
            'validatedCode' => 'private', 'code' => 'private', 'pin' => 'private',
        ], JSON_THROW_ON_ERROR));
        self::assertSame('before@example.test', $data->previous);
        self::assertSame('Requested change', $data->reason);
        self::assertSame('email', $data->changes[0]->field);
        self::assertStringNotContainsString('private', json_encode($data, JSON_THROW_ON_ERROR));
    }

    public function testHealthThresholds(): void
    {
        $healthy = [
            'failed' => 0, 'expiredLeases' => 0, 'failedRefunds' => 0,
            'oldestOverdueSeconds' => 299, 'storageFreePercent' => 10, 'storageWritable' => true,
        ];
        self::assertSame([], CheckOperations::alerts($healthy));
        self::assertSame(
            ['failed_deliveries', 'expired_leases', 'queue_overdue', 'refund_sync_failed', 'storage_low', 'storage_unavailable'],
            CheckOperations::alerts([
                'failed' => 1, 'expiredLeases' => 1, 'failedRefunds' => 1,
                'oldestOverdueSeconds' => 300, 'storageFreePercent' => 9, 'storageWritable' => false,
            ])
        );
    }

    public static function endpoints(): iterable
    {
        foreach (['users', 'dashboard', 'overview', 'list/customers', 'list/audit', 'list/redemptions'] as $path) {
            yield [$path];
        }
    }

    #[DataProvider('endpoints')]
    public function testReadRoutesRequireTestAuthentication(string $path): void
    {
        config(['campaign.auth' => false, 'campaign.admin' => true]);
        $this->getJson('/api/admin/'.$path)->assertStatus(503)->assertJsonPath('error', 'not_configured');
    }

    public function testOperationsRejectProductionDatabase(): void
    {
        config(['database.default' => 'mariadb', 'database.connections.mariadb.database' => 'coffee_production']);
        $this->artisan('campaign:operations')->assertExitCode(2);
    }

    public function testNoOwnerSetupThroughUnattendedCommands(): void
    {
        $this->artisan('campaign:setup-owner --no-interaction')->assertFailed();
    }
}
