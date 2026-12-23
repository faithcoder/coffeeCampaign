<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Services\Admin\StaffAccounts;
use App\Services\Auth\Access;
use App\Services\CampaignSchema;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Throwable;

final class SetupOwner extends Command
{
    protected $signature = 'campaign:setup-owner';
    protected $description = 'Provision the initial Test owner from a private interactive terminal';

    public function handle(CampaignSchema $schema, StaffAccounts $accounts): int
    {
        if (!stream_isatty(STDIN) || !stream_isatty(STDOUT) || !$this->input->isInteractive()
            || !app()->environment(['local', 'staging', 'enhance']) || config('app.debug')
            || config('campaign.auth') !== true || config('campaign.admin') !== true) {
            $this->error('Use a private interactive Test terminal with staff management enabled.');
            return self::FAILURE;
        }
        try {
            $schema->verify();
            if ((DB::table('delivery_mode')->where('id', 1)->value('mode') ?? 'test') !== 'test') {
                return self::FAILURE;
            }
            $password = bin2hex(random_bytes(24));
            $accounts->create(null, Access::OWNER, $password);
        } catch (Throwable) {
            $this->error('Owner setup failed. Check for an existing account and verify the Test configuration.');
            return self::FAILURE;
        }
        $this->line('Save this owner password privately. It is shown once.');
        $this->line($password);
        return self::SUCCESS;
    }
}
