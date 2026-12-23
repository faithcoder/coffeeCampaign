<?php

declare(strict_types=1);

namespace App\Services\Auth;

use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class Access
{
    public const OWNER = 'abdullah.alarif@hosting.com';
    public const DEMO = 'admin@example.test';

    public static function reject(int $status, string $error, string $message): never
    {
        $headers = ['Cache-Control' => 'no-store'];
        if ($status === 429) {
            $headers['Retry-After'] = '60';
        }
        throw new HttpResponseException(response()->json(['status' => 'error','error' => $error,'message' => $message], $status, $headers));
    }

    public static function limit(string $key, int $maximum, int $seconds = 600): void
    {
        $bucket = hash('sha256', $key);
        DB::statement('INSERT INTO rate_limits (bucket,hits,resets_at) VALUES (?,1,DATE_ADD(UTC_TIMESTAMP(3), INTERVAL ? SECOND))
            ON DUPLICATE KEY UPDATE hits=IF(resets_at<=UTC_TIMESTAMP(3),1,hits+1),
            resets_at=IF(resets_at<=UTC_TIMESTAMP(3),VALUES(resets_at),resets_at)', [$bucket, $seconds]);
        if (DB::table('rate_limits')->where('bucket', $bucket)->value('hits') > $maximum) {
            self::reject(429, 'rate_limited', 'Too many attempts. Try again later.');
        }
    }

    public static function audit(?string $user, string $action, string $entity, array $detail = []): void
    {
        DB::table('audit_events')->insert([
            'id' => Str::uuid()->toString(), 'actor_id' => $user, 'action' => $action,
            'entity_id' => $entity, 'detail' => json_encode((object)$detail, JSON_THROW_ON_ERROR),
        ]);
    }

    public static function otpOnly(string $email): bool
    {
        return app()->environment(['local','testing']) && config('campaign.require_mfa') === false && $email === self::DEMO;
    }
}
