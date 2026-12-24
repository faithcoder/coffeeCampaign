<?php

declare(strict_types=1);

namespace App\Services;

use App\Services\Auth\ClientAddress;
use Illuminate\Support\Facades\DB;
use RuntimeException;

final class EnhanceTest
{
    public function __construct(private ClientAddress $addresses)
    {
    }

    public function check(): void
    {
        Campaigns\Upmind::validateConfig();
        $db = CampaignSchema::connection();
        $root = realpath((string)config('filesystems.disks.local.root'));
        $release = realpath(base_path('..'));
        if (!app()->environment('enhance') || config('app.debug') || config('campaign.mode') !== 'test'
            || config('app.url') !== 'https://campaign.eyhost.top'
            || config('database.default') !== 'mariadb' || !empty($db['url'])
            || !in_array($db['host'] ?? '', ['127.0.0.1','localhost','::1'], true)
            || !preg_match('/^[a-zA-Z0-9_]+_test$/D', (string)($db['database'] ?? ''))
            || config('campaign.demo') !== false || config('campaign.require_mfa') !== true
            || config('campaign.legacy') !== false || !defined('PASSWORD_ARGON2ID')
            || !config('campaign.valid_delivery') || !$this->addresses->validConfiguration()
            || !config('app.key') || strlen((string)config('campaign.signing')) < 32
            || !preg_match('/^[a-f0-9]{64}$/D', (string)config('campaign.encryption'))
            || config('campaign.signing') === config('campaign.encryption')
            || !$root || !$release || !is_dir($root) || !is_writable($root) || !is_executable($root)
            || str_starts_with($root.'/', $release.'/') || (fileperms($root) & 0077) !== 0) {
            throw new RuntimeException('Invalid Enhance Test configuration.');
        }
        foreach (['auth','admin','management','counter','finance','delivery','worker'] as $feature) {
            if (config('campaign.'.$feature) !== true) {
                throw new RuntimeException('Incomplete Enhance Test feature configuration.');
            }
        }
        foreach (['receipts','proofs','banners'] as $folder) {
            if (is_link($root.'/'.$folder)) {
                throw new RuntimeException('Private uploads cannot be symlinks.');
            }
        }
        $server = DB::selectOne('SELECT VERSION() AS engine, DATABASE() AS dbname');
        if (!str_contains($server->engine, 'MariaDB') || $server->dbname !== $db['database']) {
            throw new RuntimeException('Expected local Test MariaDB.');
        }
    }
}
