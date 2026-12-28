<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Services\Auth\ClientAddress;
use Dotenv\Dotenv;
use Illuminate\Console\Command;
use Throwable;

final class CheckEnhanceBuild extends Command
{
    protected $signature = 'campaign:check-build {shared} {--cached}';
    protected $description = 'Verify the private Enhance build environment without displaying credentials';

    public function handle(ClientAddress $addresses): int
    {
        $shared = $this->argument('shared');
        if ($this->option('cached')) {
            if (!app()->configurationIsCached() || !app()->routesAreCached() || !app()->environment('enhance')
                || config('filesystems.disks.local.root') !== $shared.'/private' || !$addresses->validConfiguration()) {
                $this->error('Check the cached Enhance environment, IP mode and private storage.');
                return self::FAILURE;
            }
            app('encrypter');
            return self::SUCCESS;
        }

        if (PHP_VERSION_ID < 80400 || !defined('PASSWORD_ARGON2ID') || !extension_loaded('pdo_mysql')
            || !function_exists('imagecreatefromwebp') || !function_exists('imagecreatefrompng') || !function_exists('imagejpeg')) {
            $this->error('Check PHP 8.4+, Argon2id, PDO MySQL and GD with WebP, PNG and JPEG.');
            return self::FAILURE;
        }
        foreach ([$shared, $shared.'/.env', $shared.'/private'] as $path) {
            $permissions = fileperms($path);
            if ($permissions === false || ($permissions & 0077) !== 0 || is_link($path)) {
                $this->error('Use private directories with mode 700 and mode 600 for .env.');
                return self::FAILURE;
            }
        }
        try {
            $settings = Dotenv::parse(file_get_contents($shared.'/.env'));
        } catch (Throwable) {
            $this->error('Check shared environment file syntax.');
            return self::FAILURE;
        }
        foreach ($settings as $key => $value) {
            if (getenv($key) !== false && getenv($key) !== $value) {
                $this->error('Conflicting build environment variable: '.$key);
                return self::FAILURE;
            }
        }
        return self::SUCCESS;
    }
}
