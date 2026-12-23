<?php

declare(strict_types=1);

namespace App\Services\Auth;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class Challenges
{
    public function digest(string $id, string $code, ?array $phone = null): string
    {
        $scope = $phone ? $id.':'.$phone['id'].':'.($phone['verified'] ? 'true' : 'false') : $id;
        return hash_hmac('sha256', $scope.':'.$code, config('campaign.signing'));
    }

    public function queue(string $id, string $to, string $kind, string $code, bool $binding = false): void
    {
        $template = $binding ? 'verify_phone' : $kind.'_login';
        $saved = DB::table('delivery_templates')->where('name', $template)->first();
        $body = $kind === 'sms' ? 'Your Hosting.com OTP is {code}' :
            ($saved->body ?? 'Your verification code is {code}. It expires in five minutes.');
        if (substr_count($body, '{code}') !== 1) {
            throw new \RuntimeException('Invalid OTP template.');
        }
        // No transport field. The existing Test worker can only deliver this to the private inbox.
        $payload = ['to' => $to, 'code' => $code, 'template' => $binding ? 'verify_phone' : 'login_otp',
            'message' => str_replace('{code}', $code, $body), 'templateRevision' => $saved->revision ?? 0];
        DB::table('delivery_outbox')->insert([
            'id' => Str::uuid()->toString(), 'delivery_key' => ($binding ? 'bind:' : 'otp:').$id,
            'kind' => $kind, 'payload' => json_encode($payload, JSON_THROW_ON_ERROR),
            'next_run' => DB::raw('UTC_TIMESTAMP(3)'), 'queued_at' => DB::raw('UTC_TIMESTAMP(3)'),
        ]);
    }

    public function attempt(string $id, ?string $user = null): ?object
    {
        $table = $user ? 'phone_challenges' : 'otp_challenges';
        $query = DB::table($table)->where('id', $id)->whereNull('consumed_at')->where('attempts', '<', 5)
            ->whereRaw('expires_at > UTC_TIMESTAMP(3)');
        if ($user) {
            $query->where('user_id', $user);
        }
        $row = $query->lockForUpdate()->first();
        if ($row) {
            DB::table($table)->where('id', $id)->increment('attempts');
        }
        return $row;
    }

    public function consume(string $id, bool $binding = false): void
    {
        DB::table($binding ? 'phone_challenges' : 'otp_challenges')->where('id', $id)
            ->update(['consumed_at' => DB::raw('UTC_TIMESTAMP(3)')]);
    }
}
