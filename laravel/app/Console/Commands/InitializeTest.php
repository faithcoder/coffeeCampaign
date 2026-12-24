<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Services\CampaignSchema;
use App\Services\EnhanceTest;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Throwable;

final class InitializeTest extends Command
{
    protected $signature = 'campaign:init-test {database}';
    protected $description = 'Initialize an empty local Enhance Test database using the campaign SQL files';

    public function handle(EnhanceTest $profile, CampaignSchema $schema): int
    {
        try {
            $profile->check();
        } catch (Throwable) {
            $this->error('Preflight failed. Check Enhance Test settings, storage and MariaDB access. No tables created.');
            return self::FAILURE;
        }
        try {
            if ($this->argument('database') !== CampaignSchema::connection()['database']
                || (int)DB::scalar("SELECT GET_LOCK('campaign_migrations', 10)") !== 1) {
                return self::FAILURE;
            }
            try {
                $files = glob(base_path('../migrations/*.sql'));
                if (!$files || count($files) !== 56 || DB::select('SHOW TABLES')) {
                    $this->error('Require the complete SQL set and an empty Test database.');
                    return self::FAILURE;
                }
                DB::statement('CREATE TABLE schema_migrations (name VARCHAR(255) PRIMARY KEY, checksum CHAR(64) NOT NULL,
                    applied_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)) ENGINE=InnoDB');
                foreach ($files as $file) {
                    $sql = file_get_contents($file);
                    DB::statement($sql);
                    DB::table('schema_migrations')->insert(['name' => basename($file), 'checksum' => hash('sha256', $sql)]);
                }
                $schema->verify();
            } finally {
                DB::scalar("SELECT RELEASE_LOCK('campaign_migrations')");
            }
        } catch (Throwable) {
            $this->error('Initialization failed. MariaDB DDL can partially commit. Inspect before using a new empty Test database.');
            return self::FAILURE;
        }
        $this->info('Empty Test schema initialized and verified.');
        return self::SUCCESS;
    }
}
