<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Services\CampaignSchema;
use App\Services\EnhanceTest;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use RuntimeException;

final class UpgradeInvoices extends Command
{
    protected $signature = 'campaign:upgrade-invoices {database}';
    protected $description = 'Apply only the additive invoice migration to a verified Enhance schema';

    public function handle(EnhanceTest $profile, CampaignSchema $schema): int
    {
        $profile->check();
        if ($this->argument('database') !== CampaignSchema::connection()['database']
            || (int)DB::scalar("SELECT GET_LOCK('campaign_migrations', 10)") !== 1) {
            return self::FAILURE;
        }
        try {
            $files = glob(base_path('../migrations/*.sql'));
            $applied = DB::table('schema_migrations')->pluck('checksum', 'name');
            if (count($files) !== 57 || !in_array(count($applied), [56,57], true)) {
                throw new RuntimeException('Expected schema 056 or 057.');
            }
            foreach (array_slice($files, 0, 56) as $file) {
                if ($applied->get(basename($file)) !== hash_file('sha256', $file)) {
                    throw new RuntimeException('Migration checksum mismatch.');
                }
            }
            if (count($applied) === 56) {
                $file = $files[56];
                if (basename($file) !== '057_upmind_payment.sql') {
                    throw new RuntimeException('Unexpected migration.');
                }
                DB::statement(file_get_contents($file));
                DB::table('schema_migrations')->insert(['name' => basename($file), 'checksum' => hash_file('sha256', $file)]);
            }
            $schema->verify();
        } finally {
            DB::scalar("SELECT RELEASE_LOCK('campaign_migrations')");
        }
        return self::SUCCESS;
    }
}
