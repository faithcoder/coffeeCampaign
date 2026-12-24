<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Services\Delivery\TestWorker;
use Illuminate\Console\Command;
use Throwable;

final class DeliverCampaign extends Command
{
    protected $signature = 'campaign:deliver';
    protected $description = 'Queue reminders and process up to 50 due campaign deliveries';

    public function handle(TestWorker $worker): int
    {
        try {
            $counts = $worker->run(true);
        } catch (Throwable) {
            $this->error('Test delivery stopped. Check worker enablement, Test mode, database and template configuration.');
            return self::FAILURE;
        }
        $this->info("Queued {$counts['queued']} reminders. Processed {$counts['processed']} Test jobs.");
        return self::SUCCESS;
    }
}
