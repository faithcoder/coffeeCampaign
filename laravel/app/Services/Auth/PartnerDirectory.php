<?php

declare(strict_types=1);

namespace App\Services\Auth;

use App\Models\CampaignUser;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class PartnerDirectory
{
    // A directory OTP proves control of this contact only. Never attach a
    // shared shop phone to the person named in an adjacent email field.
    public static function resolve(string $contact, bool $lock = false): ?array
    {
        if (!config('campaign.counter') || in_array($contact, [Access::OWNER, Access::DEMO], true)) {
            return null;
        }
        $email = str_contains($contact, '@');
        $key = $email ? $contact : 'tel:'.$contact;
        $role = CampaignUser::where('email', $key)->value('role');
        if ($role && $role !== 'partner') {
            return null;
        }
        $query = self::matchingBranches($contact)->where('o.active', 1);
        $ids = ($lock ? $query->sharedLock() : $query)->orderBy('o.id')->pluck('o.id')->all();
        if (!$ids) {
            return null;
        }
        $scope = hash('sha256', json_encode([$key,$ids], JSON_THROW_ON_ERROR));
        return ['id' => 'directory-'.$scope,'verified' => false,'key' => $key,'branches' => $ids];
    }

    public static function isAssigned(string $contact): bool
    {
        return self::matchingBranches($contact)->sharedLock()->first(['o.id']) !== null;
    }

    private static function matchingBranches(string $contact): \Illuminate\Database\Query\Builder
    {
        $email = str_contains($contact, '@');
        $query = DB::table('outlets as o')->join('partners as p', 'p.id', '=', 'o.partner_id')
            ->where(['o.archived' => 0,'p.archived' => 0]);
        if ($email) {
            $query->whereRaw('(BINARY LOWER(TRIM(p.admin_email))=? OR BINARY LOWER(TRIM(o.admin_email))=?)', [$contact,$contact]);
        } else {
            $query->where(function ($q) use ($contact) {
                foreach (['p.admin_phone','o.admin_phone'] as $column) {
                    $q->orWhereRaw("REGEXP_REPLACE($column, '[+ ()-]', '') IN (?,?)", [substr($contact, 1),substr($contact, 3)]);
                }
                $q->orWhereRaw('(o.phone_verified = 1 AND o.phone = ?)', [$contact]);
            });
        }
        return $query;
    }

    public static function account(array $grant): CampaignUser
    {
        DB::statement(
            "INSERT INTO users(id,email,name,role) VALUES (?,?,?,'partner') ON DUPLICATE KEY UPDATE id=id",
            [(string)Str::uuid(),$grant['key'],'Partner']
        );
        return CampaignUser::where(['email' => $grant['key'],'role' => 'partner'])->lockForUpdate()->first()
            ?? Access::reject(409, 'contact_review_required', 'This contact requires support review.');
    }

    public static function restore(CampaignUser $user, string $token): void
    {
        $grant = self::resolve(Str::after($user->email, 'tel:'));
        if ($user->role !== 'partner' || !$grant || $grant['key'] !== $user->email || !str_starts_with($token, $grant['id'].'-')) {
            Access::reject(401, 'access_changed', 'Branch access changed. Sign in again.');
        }
        $user->directoryBranches = $grant['branches'];
    }
}
