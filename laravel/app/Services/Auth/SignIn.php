<?php

declare(strict_types=1);

namespace App\Services\Auth;

use App\Models\CampaignUser;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class SignIn
{
    public function __construct(
        private Challenges $challenges,
        private Contacts $contacts,
        private Invitations $invites,
        private Sessions $sessions,
        private Staff $staff
    ) {
    }

    public function issue(string $contact, ?string $invitation, string $ip, bool $partner = false): array
    {
        $email = str_contains($contact, '@');
        $contact = $email ? strtolower($contact) : Contacts::phone($contact);
        if ($email) {
            validator(['contact' => $contact], ['contact' => 'email:filter|max:254'])->validate();
        }
        Access::limit('otp:ip:'.$ip, 10);
        Access::limit('otp:contact:'.$contact, 1, 60);
        $id = Str::uuid()->toString();
        DB::transaction(function () use ($contact, $email, $invitation, $id, $partner) {
            if ($contact === Access::OWNER) {
                return;
            }
            $inviteId = null;
            $account = null;
            if ($invitation !== null) {
                if (!$email || !($inviteId = $this->invites->find($contact, $invitation))) {
                    return;
                }
            } elseif ($partner && ($grant = PartnerDirectory::resolve($contact))
                && ($email || !$this->contacts->phoneAccount($contact))) {
                $account = $grant;
            } elseif (!$email) {
                $account = $this->contacts->phoneAccount($contact);
                if (!$account || ($partner && !CampaignUser::whereKey($account['id'])->where('role', 'partner')->exists())) {
                    return;
                }
            } else {
                $user = CampaignUser::where('email', $contact)->first();
                if (!$user || ($partner && ($user->role !== 'partner' || !$user->outletIds()->exists())) || ($user->role === 'admin' && !Access::otpOnly($contact)
                    && !DB::table('admin_mfa')->where('user_id', $user->id)->exists())) {
                    return;
                }
            }
            $code = (string)random_int(100000, 999999);
            DB::table('otp_challenges')->insert([
                'id' => $id, 'email' => $contact, 'channel' => $email ? 'email' : 'phone', 'invitation_id' => $inviteId,
                'digest' => $this->challenges->digest($id, $code, $account),
                'expires_at' => DB::raw('UTC_TIMESTAMP(3) + INTERVAL 5 MINUTE'),
            ]);
            $this->challenges->queue($id, $contact, $email ? 'email' : 'sms', $code);
        });
        $result = ['status' => 'accepted','challengeId' => $id,'message' => 'If the account is eligible, a code will be sent.'];
        if (Access::otpOnly($contact)) {
            $result['testOtpOnly'] = true;
        }
        return $result;
    }

    public function verify(Request $request, string $id, string $code, string $mfa): JsonResponse
    {
        Access::limit('verify:'.$request->attributes->get('campaign_ip'), 30);
        // Return a failed attempt normally so its counter commits before responding.
        $session = DB::transaction(function () use ($request, $id, $code, $mfa) {
            $otp = $this->challenges->attempt($id);
            if (!$otp || $otp->email === Access::OWNER) {
                return null;
            }
            $phone = $otp->channel === 'phone' ? $this->contacts->phoneAccount($otp->email) : null;
            if (($otp->channel === 'phone' && !$phone)
                || !hash_equals($otp->digest, $this->challenges->digest($otp->id, $code, $phone))) {
                $grant = $otp->invitation_id === null ? PartnerDirectory::resolve($otp->email) : null;
                if (!$grant || !hash_equals($otp->digest, $this->challenges->digest($id, $code, $grant))
                    || ($otp->channel === 'phone' && $phone)) {
                    return null;
                }
                $member = PartnerDirectory::account($grant);
                if ($otp->channel === 'email' && !$this->contacts->bind($member->id, 'email', $otp->email)) {
                    Access::reject(409, 'contact_review_required', 'This contact requires support review.');
                }
                $this->challenges->consume($id);
                Access::audit($member->id, 'partner.directory_login', $id, ['channel' => $otp->channel]);
                return $this->sessions->start($request, $member->id, $otp->channel, $grant['id'].'-');
            }
            $user = match (true) {
                $otp->invitation_id !== null => $this->invites->accept($otp),
                $phone !== null => $this->contacts->phoneUser($phone, $otp),
                default => CampaignUser::where('email', $otp->email)->lockForUpdate()->first(),
            };
            if (!$user || $user->email === Access::OWNER) {
                return null;
            }
            $otpOnly = $user->role === 'admin' && Access::otpOnly($user->email);
            if ($user->role === 'admin' && !$otpOnly && !$this->staff->verifyMfa($user->id, $mfa)) {
                return null;
            }
            if ($otpOnly) {
                Access::audit($user->id, 'admin.test_email_otp', $user->id);
            }
            if ($otp->channel === 'email' && !$this->contacts->bind($user->id, 'email', $otp->email)) {
                Access::reject(409, 'contact_review_required', 'This contact requires support review.');
            }
            $this->challenges->consume($id);
            return $this->sessions->start($request, $user->id, $otp->channel, $otpOnly ? 'test-otp-' : '');
        }, 3);
        return $session ?? Access::reject(401, 'invalid_otp', 'Invalid or expired code.');
    }
}
