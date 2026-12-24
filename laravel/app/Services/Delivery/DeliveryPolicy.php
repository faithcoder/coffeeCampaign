<?php

declare(strict_types=1);

namespace App\Services\Delivery;

use Illuminate\Support\Facades\DB;

final class DeliveryPolicy
{
    public static function hosted(): bool
    {
        return app()->environment('enhance') && config('campaign.mode') === 'test'
            && config('app.url') === 'https://campaign.eyhost.top' && !config('app.debug');
    }

    public static function enabled(string $channel): bool
    {
        return self::hosted() && config('campaign.checks.'.$channel) === true;
    }

    public static function destination(string $channel, string $input): ?string
    {
        $value = strtolower(trim($input));
        if ($channel === 'email') {
            return filter_var($value, FILTER_VALIDATE_EMAIL) && !str_ends_with($value, '.test') ? $value : null;
        }
        $value = str_replace([' ', '-'], '', $value);
        return preg_match('/^(?:\+?88)?(01[3-9]\d{8})$/D', $value, $m) ? '88'.$m[1] : null;
    }

    public static function broad(string $channel): bool
    {
        return self::enabled($channel) && trim((string)config('campaign.recipients.'.$channel)) === ($channel === 'email' ? '*' : '8801*');
    }

    public static function allowed(string $channel, string $to): bool
    {
        $target = self::destination($channel, $to);
        if (!self::enabled($channel) || !$target) {
            return false;
        }
        if (self::broad($channel)) {
            return true;
        }
        foreach (explode(',', (string)config('campaign.recipients.'.$channel)) as $entry) {
            if (self::destination($channel, $entry) === $target) {
                return true;
            }
        }
        return false;
    }

    public static function state(bool $lock = false): array
    {
        $query = DB::table('delivery_mode')->where('id', 1);
        $row = ($lock ? $query->sharedLock() : $query)->first();
        return ['mode' => $row->mode ?? 'test', 'revision' => $row->revision ?? 0];
    }

    // Bind each message to the delivery session and provider settings at creation.
    public static function stamp(string $channel, array $payload): array
    {
        if (!self::enabled($channel) || !self::allowed($channel, $payload['to'] ?? '')) {
            return $payload;
        }
        $state = self::state(true);
        if ($state['mode'] !== 'live') {
            return $payload;
        }
        $revision = DB::table('delivery_settings')->where('channel', $channel)->whereNotNull('encrypted_secret')->value('revision');
        if ($revision === null) {
            return $payload;
        }
        return $payload + [
            'transport' => $channel === 'sms' ? 'BulkSMSBD' : 'SMTP',
            'deliveryRevision' => $state['revision'],
            'providerRevision' => $revision,
        ];
    }
}
