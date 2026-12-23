<?php

declare(strict_types=1);

use Illuminate\Foundation\Testing\TestCase;

final class ProbeTest extends TestCase
{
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
