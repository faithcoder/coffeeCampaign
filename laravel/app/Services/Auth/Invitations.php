<?php

declare(strict_types=1);

namespace App\Services\Auth;

use App\Models\CampaignUser;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class Invitations
{
    private function pending(string $email): Builder
    {
        return DB::table('partner_invitations')->where('email', $email)->where('state', 'pending')
            ->whereRaw('expires_at > UTC_TIMESTAMP(3)');
    }

    public function find(string $email, string $token): ?string
    {
        $role = CampaignUser::where('email', $email)->value('role');
        return $role && $role !== 'partner' ? null : $this->pending($email)->where('token_hash', hash('sha256', $token))->value('id');
    }

    public function accept(object $otp): ?CampaignUser
    {
        $invite = $this->pending($otp->email)->where('id', $otp->invitation_id)->lockForUpdate()->first();
        if (!$invite || $invite->email !== $otp->email || $otp->channel !== 'email') {
            return null;
        }
        $ids = DB::table('invitation_outlets as io')->join('outlets as o', 'o.id', '=', 'io.outlet_id')
            ->where('io.invitation_id', $invite->id)->where('o.archived', 0)->sharedLock()->pluck('o.id');
        if ($ids->isEmpty()) {
            return null;
        }
        DB::statement(
            "INSERT INTO users(id,email,name,role) VALUES (?,?,?,'partner') ON DUPLICATE KEY UPDATE id=id",
            [Str::uuid()->toString(),$invite->email,$invite->name]
        );
        $user = CampaignUser::where('email', $invite->email)->lockForUpdate()->first();
        if (!$user || $user->role !== 'partner') {
            return null;
        }
        $records = $ids->map(fn (string $id) => [
            'user_id' => $user->id, 'outlet_id' => $id, 'manages_business' => $invite->manages_business,
        ])->all();
        DB::table('memberships')->upsert($records, ['user_id','outlet_id'], $invite->manages_business ? ['manages_business'] : ['user_id']);
        DB::table('partner_invitations')->where('id', $invite->id)->update(['state' => 'accepted','accepted_by' => $user->id]);
        Access::audit($user->id, 'partner.invitation_accepted', $invite->id);
        return $user;
    }
}
