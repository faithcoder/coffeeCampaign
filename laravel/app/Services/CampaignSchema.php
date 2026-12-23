<?php

declare(strict_types=1);

namespace App\Services;

use Illuminate\Support\Facades\DB;
use RuntimeException;

final class CampaignSchema
{
    public static function connection(): array
    {
        $driver = config('database.default');
        if (!in_array($driver, ['mariadb', 'mysql'], true)) {
            return [];
        }
        return config('database.connections.'.$driver, []);
    }

    public function verify(): void
    {
        $db = self::connection();
        $schemas = app()->environment('testing')
            ? ['restored', 'coffee_test']
            : (app()->environment('staging') ? ['coffee_staging'] : ['coffee_development']);
        if (app()->environment('enhance')) {
            app(EnhanceTest::class)->check();
        } elseif (!app()->environment(['local', 'testing', 'staging'])
            || config('campaign.mode') !== 'test'
            || !$db
            || !empty($db['url'])
            || !in_array($db['host'], ['127.0.0.1', 'localhost', '::1'], true)
            || !in_array($db['database'], $schemas, true)) {
            throw new RuntimeException('Expected a local non-production campaign database.');
        }

        $files = glob(base_path('../migrations/*.sql'));
        if (!$files || count($files) < 56) {
            throw new RuntimeException('Incomplete campaign migration manifest.');
        }

        $applied = DB::table('schema_migrations')->pluck('checksum', 'name');
        if (app()->environment('enhance') && ($applied->count() !== count($files)
            || DB::table('delivery_mode')->where('mode', 'live')->exists())) {
            throw new RuntimeException('Unexpected schema or Live workspace.');
        }
        foreach ($files as $index => $file) {
            $name = basename($file);
            if (!str_starts_with($name, sprintf('%03d_', $index + 1))
                || $applied->get($name) !== hash_file('sha256', $file)) {
                throw new RuntimeException('Campaign schema mismatch.');
            }
        }
    }
}
