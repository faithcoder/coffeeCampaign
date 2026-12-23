<?php

declare(strict_types=1);

namespace App\Services\Auth;

use App\Models\CampaignUser;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class Contacts
{
    public static function phone(string $raw): string
    {
        $number = str_replace([' ', '-'], '', trim($raw));
        if (!preg_match('/^(?:\+?88)?(01[3-9][0-9]{8})$/D', $number, $parts)) {
            Access::reject(422, 'invalid_phone', 'Enter a Bangladesh mobile number, such as 01700000000.');
        }
        return '+88'.$parts[1];
    }

    public function phoneAccount(string $phone): ?array
    {
        $verified = DB::table('contacts as c')->join('users as u', 'u.id', '=', 'c.user_id')
            ->where('c.kind', 'phone')->where('c.value', $phone)->where('u.role', '<>', 'admin')
            ->sharedLock()->value('u.id');
        if ($verified) {
            return ['id' => $verified, 'verified' => true];
        }
        // Only an unambiguous audited manual grant can bootstrap an unverified number.
        $matches = DB::select("SELECT DISTINCT u.id FROM invoice_requests i
            JOIN vouchers v ON v.request_id=i.id AND v.source='manual'
            JOIN users u ON u.id=v.user_id AND u.role='customer' AND u.email=i.email_key
            WHERE i.phone_unverified=? AND EXISTS(SELECT 1 FROM audit_events a
            WHERE a.entity_id=v.id AND a.action='customer.voucher_issued' AND a.actor_id IS NOT NULL)
            LIMIT 2", [$phone]);
        if (count($matches) !== 1) {
            return null;
        }
        $id = $matches[0]->id;
        $other = DB::selectOne(
            "SELECT 1 FROM contacts WHERE user_id=? AND kind='phone'
            UNION ALL SELECT 1 FROM vouchers v JOIN invoice_requests i ON i.id=v.request_id
            WHERE v.user_id=? AND (v.source='upmind' OR (i.phone_unverified<>'' AND i.phone_unverified<>?)) LIMIT 1",
            [$id,$id,$phone]
        );
        return $other ? null : ['id' => $id, 'verified' => false];
    }

    public function bind(string $id, string $kind, string $value): bool
    {
        DB::statement('INSERT INTO contacts(id,user_id,kind,value,verified_at) VALUES (?,?,?,?,UTC_TIMESTAMP(3))
            ON DUPLICATE KEY UPDATE id=id', [Str::uuid()->toString(),$id,$kind,$value]);
        return DB::table('contacts')->where('kind', $kind)->where('value', $value)->lockForUpdate()->value('user_id') === $id;
    }

    public function phoneUser(array $phone, object $otp): ?CampaignUser
    {
        $user = CampaignUser::query()->whereKey($phone['id'])->where('role', '<>', 'admin')->lockForUpdate()->first();
        if (!$user || $phone['verified']) {
            return $user;
        }
        if ($user->role !== 'customer' || $this->phoneAccount($otp->email) !== $phone
            || !$this->bind($user->id, 'phone', $otp->email)) {
            return null;
        }
        Access::audit($user->id, 'contact.phone_verified', $otp->id, ['method' => 'manual_customer_otp']);
        return $user;
    }

    public function requireRecentEmail(CampaignUser $user): void
    {
        if ($user->role === 'admin') {
            Access::reject(403, 'email_required', 'Administrators use email and authenticator sign-in.');
        }
        if ($user->auth_channel !== 'email' || !$user->recent) {
            Access::reject(403, 'reauthenticate', 'Sign in again with email before adding a phone.');
        }
        if (!DB::table('contacts')->where(['kind' => 'email','value' => $user->email,'user_id' => $user->id])->exists()) {
            Access::reject(403, 'email_required', 'Verify your account email first.');
        }
    }
}
