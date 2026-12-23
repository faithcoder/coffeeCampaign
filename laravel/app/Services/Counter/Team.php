<?php

declare(strict_types=1);

namespace App\Services\Counter;

use App\Services\Auth\Access;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class Team
{
    public function __construct(private TestOutbox $outbox)
    {
    }

    public function invite(string $actor, array $data): string
    {
        return DB::transaction(function () use ($actor, $data) {
            $email = strtolower($data['email']);
            $role = DB::table('users')->where('email', $email)->value('role');
            if ($role && $role !== 'partner') {
                Access::reject(409, 'account_review_required', 'This email belongs to a different account role.');
            }
            $ids = array_unique($data['outletIds']);
            $outlets = DB::table('outlets')->whereIn('id', $ids)->where(['active' => 1,'archived' => 0])
                ->orderBy('id')->sharedLock()->pluck('id');
            if ($outlets->count() !== count($ids)) {
                Access::reject(422, 'invalid_outlet', 'Select active outlets only.');
            }
            $id = (string)Str::uuid();
            $token = bin2hex(random_bytes(32));
            DB::table('partner_invitations')->insert([
                'id' => $id, 'email' => $email, 'name' => $data['name'], 'token_hash' => hash('sha256', $token),
                'expires_at' => DB::raw('UTC_TIMESTAMP(3) + INTERVAL 48 HOUR'), 'created_by' => $actor,
                'manages_business' => $data['managesBusiness'] ?? false,
            ]);
            DB::table('invitation_outlets')->insert($outlets->map(fn ($branch) => ['invitation_id' => $id,'outlet_id' => $branch])->all());
            $url = rtrim(config('app.url'), '/').'/invite/'.$token;
            $this->outbox->message('invitation:'.$id, 'partner_invitation', $email, compact('url'));
            Access::audit($actor, 'partner.invited', $id, ['outletIds' => $outlets->all()]);
            return $id;
        });
    }

    public function change(string $actor, string $id, string $action, ?string $reason): array
    {
        if ($action === 'resend') {
            Access::limit('invite-resend:'.$id, 3, 3600);
        }
        return DB::transaction(function () use ($actor, $id, $action, $reason) {
            $query = DB::table('partner_invitations')->where(['id' => $id,'state' => 'pending']);
            if ($action === 'revoke') {
                if (!$query->update(['state' => 'revoked'])) {
                    Access::reject(409, 'invalid_state', 'Only pending invitations can be revoked.');
                }
                Access::audit($actor, 'partner.invitation_revoked', $id, compact('reason'));
                return ['status' => 'revoked'];
            }
            $invite = $query->whereRaw('expires_at>UTC_TIMESTAMP(3)')->lockForUpdate()->first();
            $payload = DB::table('delivery_outbox')->where('delivery_key', 'invitation:'.$id)->value('payload');
            $url = json_decode($payload ?? '{}')->url ?? null;
            if (!$invite || !$url) {
                Access::reject(409, 'inactive', 'Invitation unavailable. Refresh Team access.');
            }
            $resend = $action === 'resend';
            if ($resend) {
                $this->outbox->message('invite-resend:'.$id.':'.Str::uuid(), 'partner_invitation', $invite->email, compact('url'));
            }
            Access::audit($actor, $resend ? 'partner.resent' : 'partner.link', $id);
            return $resend ? ['status' => 'queued'] : compact('url');
        });
    }

    public function membership(string $actor, string $action, array $data): void
    {
        DB::transaction(function () use ($actor, $action, $data) {
            $user = $data['userId'];
            $branch = $data['outletId'];
            $member = DB::table('memberships')->where(['user_id' => $user,'outlet_id' => $branch]);
            if (!$member->lockForUpdate()->first()) {
                Access::reject(409, 'missing', 'The membership changed. Reload the team.');
            }
            if ($action === 'manager') {
                $member->update(['manages_business' => $data['enabled']]);
                Access::audit($actor, 'partner.manager', $user, $data);
                return;
            }
            DB::update("UPDATE partner_invitations i JOIN invitation_outlets io ON io.invitation_id=i.id
                JOIN users u ON u.email=i.email SET i.state='revoked'
                WHERE u.id=? AND io.outlet_id=? AND i.state='pending'", [$user,$branch]);
            $member->delete();
            DB::table('sessions')->where('user_id', $user)->delete();
            Access::audit($actor, 'partner.access_removed', $user, ['outletId' => $branch,'reason' => $data['reason']]);
        }, 3);
    }
}
