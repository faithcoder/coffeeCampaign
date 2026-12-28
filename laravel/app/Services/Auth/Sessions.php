<?php

declare(strict_types=1);

namespace App\Services\Auth;

use App\Models\CampaignUser;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\Cookie;

final class Sessions
{
    private function cookieName(): string
    {
        return app()->environment('enhance') ? '__Host-campaign_enhance_test' : 'campaign_test_session';
    }

    public function localAllowed(Request $request): bool
    {
        $host = '127.0.0.1:'.$request->server('SERVER_PORT');
        $origin = 'http://'.$host;
        return app()->environment('local') && config('campaign.demo') === true
            && !config('campaign.proxies') && config('app.url') === $origin
            && $request->server('REMOTE_ADDR') === '127.0.0.1'
            && $request->server('SERVER_ADDR', $request->server('SERVER_NAME')) === '127.0.0.1'
            && $request->header('Host') === $host
            && $request->header('Origin', $request->isMethod('POST') ? '' : $origin) === $origin
            && in_array($request->header('Sec-Fetch-Site', 'none'), ['same-origin','none'], true)
            && !preg_grep('/^(forwarded$|x-forwarded-|cf-|x-real-ip$|via$)/i', array_keys($request->headers->all()));
    }

    private function cookie(string $value, int $expires): Cookie
    {
        return Cookie::create($this->cookieName(), $value, $expires, '/', null, str_starts_with(config('app.url'), 'https://'), true, false, 'strict');
    }

    public function revoke(Request $request): void
    {
        $token = $request->cookie($this->cookieName());
        if (is_string($token)) {
            DB::table('sessions')->where('token_hash', hash('sha256', $token))->delete();
        }
    }

    public function start(Request $request, string $user, string $channel, string $prefix = ''): JsonResponse
    {
        $this->revoke($request);
        $token = $prefix.bin2hex(random_bytes(32));
        $csrf = bin2hex(random_bytes(32));
        DB::table('sessions')->insert([
            'token_hash' => hash('sha256', $token), 'user_id' => $user, 'csrf_token' => $csrf,
            'expires_at' => DB::raw('UTC_TIMESTAMP(3) + INTERVAL 8 HOUR'), 'auth_channel' => $channel,
        ]);
        return response()->json(['status' => 'verified','csrf' => $csrf])->withCookie($this->cookie($token, time() + 28800));
    }

    public function logout(Request $request): JsonResponse
    {
        $this->revoke($request);
        return response()->json(['status' => 'signed_out'])->withCookie($this->cookie('', 1));
    }

    public function current(Request $request): CampaignUser
    {
        $token = $request->cookie($this->cookieName());
        $user = is_string($token) ? CampaignUser::query()->join('sessions as s', 'users.id', '=', 's.user_id')
            ->where('s.token_hash', hash('sha256', $token))->whereRaw('s.expires_at > UTC_TIMESTAMP(3)')
            ->selectRaw('users.*, s.csrf_token, s.auth_channel, s.authenticated_at >= UTC_TIMESTAMP(3) - INTERVAL 15 MINUTE AS recent')
            ->first() : null;
        if (!$user || (str_starts_with($token, 'test-otp-') && ($user->role !== 'admin' || !Access::otpOnly($user->email)))
            || ($user->auth_channel === 'local_admin' && (!$this->localAllowed($request) || $user->role !== 'admin' || $user->email !== Access::DEMO))) {
            Access::reject(401, 'authentication_required', 'Sign in to continue.');
        }
        if (!$request->isMethodSafe() && (count($request->headers->all('x-csrf-token')) !== 1
            || !is_string($user->csrf_token) || $user->csrf_token === ''
            || !hash_equals($user->csrf_token, (string)$request->header('X-CSRF-Token')))) {
            Access::reject(403, 'csrf_failed', 'Refresh the page and try again.');
        }
        if (str_starts_with($token, 'directory-')) {
            PartnerDirectory::restore($user, $token);
        }
        $user->staffAccess = $user->role === 'admin' && (str_starts_with($token, 'staff-') || str_starts_with($token, 'owner-'));
        $user->superUser = $user->staffAccess && str_starts_with($token, 'owner-') && $user->email === Access::OWNER;
        $user->localInbox = $user->auth_channel === 'local_admin';
        return $user;
    }
}
