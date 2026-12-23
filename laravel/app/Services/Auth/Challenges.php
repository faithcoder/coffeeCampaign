<?php

declare(strict_types=1);

namespace App\Services\Auth;

use Illuminate\Support\Facades\DB;
use App\Services\Counter\TestOutbox;

final class Challenges
{
    public function __construct(private TestOutbox $outbox)
    {
    }

    public function digest(string $id, string $code, ?array $phone = null): string
    {
        $scope = $phone ? $id.':'.$phone['id'].':'.($phone['verified'] ? 'true' : 'false') : $id;
        return hash_hmac('sha256', $scope.':'.$code, config('campaign.signing'));
    }

    public function queue(string $id, string $to, string $kind, string $code, bool $binding = false): void
    {
        $this->outbox->message(($binding ? 'bind:' : 'otp:').$id, $binding ? 'verify_phone' : 'login_otp', $to, [
            'code' => $code, 'channel' => $kind,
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
