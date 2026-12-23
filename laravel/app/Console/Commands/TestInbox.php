<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Services\CampaignSchema;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Symfony\Component\Console\Output\OutputInterface;
use Throwable;

final class TestInbox extends Command
{
    protected $signature = 'campaign:test-inbox';
    protected $description = 'Read recent simulated Test messages for one recipient in a private terminal';

    public function handle(CampaignSchema $schema): int
    {
        if (!app()->environment('enhance') || !$this->input->isInteractive()
            || !stream_isatty(STDIN) || !stream_isatty(STDOUT)) {
            return self::FAILURE;
        }
        try {
            $schema->verify();
            $to = trim((string)$this->ask('Test recipient email or E.164 number'));
            if (!filter_var($to, FILTER_VALIDATE_EMAIL) && !preg_match('/^\+[1-9]\d{7,14}$/D', $to)) {
                return self::INVALID;
            }
            $rows = DB::table('message_inbox')->whereRaw("JSON_UNQUOTE(JSON_EXTRACT(payload, '$.to')) = ?", [$to])
                ->whereRaw('created_at >= UTC_TIMESTAMP(3) - INTERVAL 15 MINUTE')->latest('created_at')->limit(5)->get();
            foreach ($rows as $row) {
                $fields = json_decode($row->payload, true, flags: JSON_THROW_ON_ERROR);
                $this->output->writeln(json_encode([$row->created_at, array_intersect_key(
                    $fields,
                    array_flip(['template','code','url','message'])
                )], JSON_THROW_ON_ERROR), OutputInterface::OUTPUT_RAW);
            }
            $this->info('Recent simulated messages: '.$rows->count());
            return self::SUCCESS;
        } catch (Throwable) {
            $this->error('Cannot read the Test inbox.');
            return self::FAILURE;
        }
    }
}
