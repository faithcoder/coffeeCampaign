<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Services\CampaignSchema;
use App\Services\LedgerReview;
use Illuminate\Console\Command;
use Throwable;

final class VerifyCampaign extends Command
{
    protected $signature = 'campaign:verify';
    protected $description = 'Read-only schema and original settlement reconciliation';

    public function handle(CampaignSchema $schema, LedgerReview $ledger): int
    {
        try {
            $schema->verify();
            $count = $ledger->verify();
        } catch (Throwable $error) {
            $this->error('Verification failed. Check database access, migration checksums and settlement records.');
            $this->error($error::class);
            return self::FAILURE;
        }

        $this->info("Schema verified. Matched {$count} redemptions.");
        return self::SUCCESS;
    }
}
