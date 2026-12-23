<?php

declare(strict_types=1);

namespace App\Services\Auth;

use App\Models\CampaignUser;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use OTPHP\TOTP;
use ParagonIE\ConstantTime\Base32;
use Symfony\Component\Process\Process;

final class Staff
{
    public function __construct(private Sessions $sessions)
    {
    }

    public function verifyMfa(string $id, string $code): bool
    {
        $record = DB::table('admin_mfa')->where('user_id', $id)->lockForUpdate()->first();
        if (!$record || !preg_match('/^[0-9]{6}$/D', $code)
            || !preg_match('/^([a-f0-9]{24}):([a-f0-9]{32}):((?:[a-f0-9]{2})+)$/D', $record->secret_encrypted, $parts)) {
            return false;
        }
        $secret = openssl_decrypt(
            hex2bin($parts[3]),
            'aes-256-gcm',
            hex2bin(config('campaign.encryption')),
            OPENSSL_RAW_DATA,
            hex2bin($parts[1]),
            hex2bin($parts[2])
        );
        if (!$secret || !preg_match('/^(?:[a-f0-9]{2})+$/Di', $secret)) {
            return false;
        }
        $totp = TOTP::createFromSecret(Base32::encodeUpperUnpadded(hex2bin($secret)));
        $now = intdiv(time(), 30);
        foreach ([$now - 1, $now, $now + 1] as $step) {
            if ($step > $record->last_step && hash_equals($totp->at($step * 30), $code)) {
                DB::table('admin_mfa')->where('user_id', $id)->update(['last_step' => $step]);
                return true;
            }
        }
        return false;
    }

    private function matches(#[\SensitiveParameter] string $password, string $hash): bool
    {
        if (config('campaign.legacy') === true && preg_match('/^[a-f0-9]{32}:[a-f0-9]{128}$/D', $hash)) {
            $process = new Process(['python3', '-I', base_path('tools/verify_scrypt.py')], null, [], null, 5);
            $process->setInput(json_encode([$password, $hash], JSON_THROW_ON_ERROR));
            $process->disableOutput();
            return $process->run() === 0;
        }
        return password_verify($password, $hash);
    }

    public function login(Request $request, string $email, #[\SensitiveParameter] string $password, bool $owner): JsonResponse
    {
        Access::limit('password:ip:'.$request->attributes->get('campaign_ip'), 30);
        Access::limit('password:user:'.$email, 10);
        $account = CampaignUser::query()->join('staff_credentials as c', 'users.id', '=', 'c.user_id')
            ->where('email', $email)->where('role', 'admin')->first(['users.id','users.email','c.password_hash']);
        $dummy = config('campaign.legacy') ? str_repeat('0', 32).':'.str_repeat('0', 128) : '$2y$12$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2uheWG/igi.';
        if (!$this->matches($password, $account?->password_hash ?? $dummy)
            || !$account || $account->email !== $email || $owner !== ($email === Access::OWNER)) {
            Access::reject(401, 'invalid_login', 'Check your email and password.');
        }
        return DB::transaction(function () use ($account, $request, $owner) {
            $current = DB::table('staff_credentials as c')->join('users as u', 'u.id', '=', 'c.user_id')
                ->where('u.id', $account->id)->where('u.email', $account->email)->where('u.role', 'admin')
                ->lockForUpdate()->value('password_hash');
            if ($current !== $account->password_hash) {
                Access::reject(401, 'invalid_login', 'Password changed. Sign in again.');
            }
            Access::audit($account->id, $owner ? 'owner.sign_in' : 'admin.password_login', $account->id);
            return $this->sessions->start($request, $account->id, 'email', $owner ? 'owner-' : 'staff-');
        });
    }
}
