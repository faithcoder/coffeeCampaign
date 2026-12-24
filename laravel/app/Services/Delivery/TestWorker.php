<?php

declare(strict_types=1);

namespace App\Services\Delivery;

use App\Services\Auth\Access;
use App\Services\CampaignSchema;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Http\Exceptions\HttpResponseException;
use Throwable;

final class TestWorker
{
    private const DELAYS = [1 => 60, 300, 1800, 7200, 21600, 43200, 86400];

    public function __construct(private CampaignSchema $schema, private Reminders $reminders, private ProviderCheck $provider)
    {
    }

    private function guarded(callable $task, int $tries = 3): mixed
    {
        return DB::transaction(function () use ($task) {
            $mode = DB::table('delivery_mode')->where('id', 1)->sharedLock()->value('mode');
            if (($mode ?? 'test') !== 'test' && !DeliveryPolicy::hosted()) {
                Access::reject(503, 'restricted', 'Test worker paused.');
            }
            return $task();
        }, $tries);
    }

    public function run(bool $schedule = false): array
    {
        if (config('campaign.worker') !== true || config('app.debug') || strlen((string) config('campaign.signing')) < 32
            || (CampaignSchema::connection()['database'] ?? null) === 'restored'
            || !filter_var(config('app.url'), FILTER_VALIDATE_URL)
            || (app()->environment('staging') && !str_starts_with(config('app.url'), 'https://'))) {
            Access::reject(503, 'disabled', 'The Test worker is disabled or unconfigured.');
        }
        $this->schema->verify();
        DB::statement("SET SESSION time_zone = '+00:00'");
        DB::statement('SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED');
        $queued = $schedule ? $this->guarded(fn () => $this->reminders->queue()) : 0;
        $processed = 0;
        while ($processed < 50) {
            $claim = $this->guarded(fn () => $this->claim());
            if (!$claim) {
                break;
            }
            $processed++;
            if ($claim->lease_token) {
                // Never replay a provider submission on a database deadlock.
                $this->guarded(fn () => $this->deliver($claim), 1);
            }
        }
        return compact('processed', 'queued');
    }

    private function claim(): ?object
    {
        $job = DB::table('delivery_outbox')
            ->whereRaw("((state='pending' AND next_run<=UTC_TIMESTAMP(3)) OR (state='leased' AND lease_until<=UTC_TIMESTAMP(3)))")
            ->orderBy('next_run')->orderBy('id')->lock('for update skip locked')->first(['id', 'state', 'attempts', 'lease_token', 'payload']);
        if (!$job) {
            return null;
        }
        if ($job->state === 'leased') {
            $external = isset(json_decode($job->payload)->transport);
            $this->finish($job, null, $external, $external ? 'Submission unknown. Check the provider before resending.' : null);
            $job->lease_token = null;
            return $job;
        }
        $job->lease_token = (string) Str::uuid();
        DB::table('delivery_outbox')->where('id', $job->id)->update([
            'state' => 'leased', 'attempts' => ++$job->attempts, 'lease_token' => $job->lease_token,
            'lease_until' => DB::raw('UTC_TIMESTAMP(3)+INTERVAL 30 SECOND'),
        ]);
        DB::table('delivery_attempts')->insert([
            'token' => $job->lease_token, 'job_id' => $job->id, 'attempt_no' => $job->attempts, 'started_at' => DB::raw('UTC_TIMESTAMP(3)'),
        ]);
        return $job;
    }

    private function finish(object $job, ?int $status, bool $stop = false, ?string $failure = null): void
    {
        $ok = $status >= 200 && $status < 300;
        $delay = $ok || $stop ? null : (self::DELAYS[$job->attempts] ?? null);
        $state = $ok ? 'delivered' : ($delay ? 'pending' : 'failed');
        $retry = $delay ? DB::raw("UTC_TIMESTAMP(3)+INTERVAL $delay SECOND") : null;
        $error = $stop ? 'Delivery mode changed. Message suppressed.'
            : ($status === null ? 'Worker lease expired' : 'Simulated receiver HTTP '.$status);
        DB::table('delivery_attempts')->where('token', $job->lease_token)->update([
            'finished_at' => DB::raw('UTC_TIMESTAMP(3)'), 'http_status' => isset(json_decode($job->payload)->transport) ? null : $status, 'retry_at' => $retry,
            'outcome' => $status === null ? 'expired' : ($delay ? 'retry' : $state),
        ]);
        DB::table('delivery_outbox')->where('id', $job->id)->update([
            'state' => $state, 'next_run' => $retry ?? DB::raw('UTC_TIMESTAMP(3)'), 'last_error' => $ok ? null : ($failure ?? $error),
            'lease_until' => null, 'lease_token' => null,
        ]);
    }

    private function deliver(object $claim): void
    {
        $job = DB::table('delivery_outbox')->where(['id' => $claim->id, 'state' => 'leased', 'lease_token' => $claim->lease_token])
            ->whereRaw('lease_until>UTC_TIMESTAMP(3)')->lockForUpdate()->first();
        if (!$job) {
            return;
        }
        $payload = json_decode($job->payload, true, flags: JSON_THROW_ON_ERROR);
        if (isset($payload['transport'])) {
            $state = DeliveryPolicy::state(true);
            if ($state['mode'] !== 'live' || ($payload['deliveryRevision'] ?? null) !== $state['revision']
                || !in_array($job->kind, ['email','sms'], true)
                || !DeliveryPolicy::allowed($job->kind, $payload['to'] ?? '')) {
                $this->finish($job, 409, true);
                return;
            }
            if (!$this->activeCode($job->delivery_key)) {
                $this->finish($job, 410, true, 'Verification code expired or already used.');
                return;
            }
            try {
                $this->provider->submit($job->kind, $payload);
            } catch (HttpResponseException $error) {
                $this->finish($job, 422, true, $error->getResponse()->getData(true)['message']);
                return;
            } catch (Throwable) {
                $this->finish($job, 502, true, 'Submission unconfirmed. Check provider records before resending.');
                return;
            }
            $this->finish($job, 202);
        } elseif ($job->attempts <= ($payload['testFailures'] ?? 0)) {
            $this->finish($job, 500);
        } elseif ($job->kind === 'upmind') {
            if (isset($payload['_destination'])) {
                $status = \App\Services\Campaigns\Upmind::deliver($payload);
                $this->finish($job, $status ?: null, false, $status ? 'Webhook HTTP '.$status : 'Webhook unavailable or destination changed.');
            } else {
                $this->finish($job, $this->simulateEvent($payload, $job->attempts));
            }
        } else {
            DB::table('message_inbox')->upsert([[
                'delivery_key' => $job->delivery_key, 'kind' => $job->kind, 'payload' => $job->payload,
            ]], ['delivery_key'], ['delivery_key']);
            $this->finish($job, 200);
        }
    }

    private function activeCode(string $key): bool
    {
        [$type, $id] = array_pad(explode(':', $key, 2), 2, null);
        $table = match ($type) {
            'otp' => 'otp_challenges', 'bind' => 'phone_challenges',
            'outlet-phone' => 'outlet_phone_challenges', default => null,
        };
        return !$table || DB::table($table)->where('id', $id)->whereNull('consumed_at')
            ->where('attempts', '<', 5)->whereRaw('expires_at>UTC_TIMESTAMP(3)')->exists();
    }

    private function simulateEvent(array $payload, int $attempt): int
    {
        if (($payload['event'] ?? null) !== 'voucher.redeemed') {
            return 204;
        }
        $invoice = $payload['invoiceNumber'] ?? '';
        $email = DB::table('invoice_requests')->where('invoice_number', $invoice)->value('signed_email');
        if (!$email || !hash_equals(hash_hmac('sha256', $invoice.':'.$email, (string)config('campaign.upmind_key')), $payload['validatedCode'] ?? '')) {
            return 401;
        }
        $reference = $payload['redemption']['reference'] ?? null;
        if (!$reference) {
            return 400;
        }
        $event = array_intersect_key($payload, array_flip(['event', 'invoiceNumber', 'validatedCode', 'voucher', 'redemption']));
        DB::table('fake_upmind_events')->upsert([[
            'reference' => $reference, 'payload' => json_encode($event, JSON_THROW_ON_ERROR),
        ]], ['reference'], ['reference']);
        return $attempt === 1 && !empty($payload['testTimeoutAfterStore']) ? 504 : 200;
    }
}
