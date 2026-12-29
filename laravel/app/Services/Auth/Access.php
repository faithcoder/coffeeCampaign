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

    public static function reject(int $status, string $error, string $message, int $retryAfter = 60): never
    {
        $headers = ['Cache-Control' => 'no-store'];
        if ($status === 429) {
            $headers['Retry-After'] = (string)$retryAfter;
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
            if (str_starts_with($key, 'delivery-')) {
                $delay = max(1, (int) DB::table('rate_limits')->where('bucket', $bucket)
                    ->selectRaw('CEIL(TIMESTAMPDIFF(MICROSECOND, UTC_TIMESTAMP(3), resets_at)/1000000) AS delay')->first()->delay);
                self::reject(429, 'rate_limited', "Dashboard limit reached. Try this action again in $delay seconds.", $delay);
            }
            self::reject(429, 'rate_limited', 'Too many attempts. Try again later.');
        }
    }

    public static function audit(?string $user, string $action, string $entity, array $detail = []): void
    {
        $request = app()->bound('request') ? request() : null;
        $operator = $user !== null && $request?->attributes->get('dashboard_actor') === $user;
        if ($operator) {
            $detail['actorRole'] = $request->attributes->get('dashboard_role');
        }
        DB::table('audit_events')->insert([
            'id' => Str::uuid()->toString(), 'actor_id' => $user, 'action' => $action,
            'entity_id' => $entity, 'detail' => json_encode((object)$detail, JSON_THROW_ON_ERROR),
        ]);
        if ($operator) {
            DB::afterCommit(fn () => $request->attributes->set('dashboard_audited', true));
        }
    }

    public static function otpOnly(string $email): bool
    {
        return app()->environment(['local','testing']) && config('campaign.require_mfa') === false && $email === self::DEMO;
    }
}
