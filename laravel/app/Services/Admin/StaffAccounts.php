<?php

declare(strict_types=1);

namespace App\Services\Admin;

use App\Models\CampaignUser;
use App\Services\Auth\Access;
use App\Services\Auth\PartnerDirectory;
use App\Services\Campaigns\Catalog;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Symfony\Component\Process\Process;

final class StaffAccounts
{
    public function listing(CampaignUser $actor): array
    {
        return DB::table('users as u')->leftJoin('staff_credentials as c', 'c.user_id', '=', 'u.id')
            ->where('u.role', 'admin')->where('u.email', 'not like', 'removed:%')
            ->selectRaw('u.id,u.email,u.created_at,c.user_id IS NOT NULL AS has_password')
            ->orderByDesc('u.created_at')->orderByDesc('u.id')->get()->map(function ($user) use ($actor) {
                $user->owner = $user->email === Access::OWNER;
                $user->canManage = !$user->owner && $user->id !== $actor->id;
                $user->canReset = $user->has_password
                    ? (!$user->owner || ($actor->superUser && $actor->id === $user->id))
                    : ($actor->superUser && !$user->owner && $user->email !== Access::DEMO);
                return Catalog::dates((array) $user);
            })->all();
    }

    public function directory(CampaignUser $actor, string $role, string $search, int $page): array
    {
        $query = CampaignUser::query()->where('role', $role)->where('email', 'not like', 'removed:%');
        if ($search !== '') {
            $query->whereRaw('(LOCATE(?, email) > 0 OR LOCATE(?, name) > 0)', [$search, $search]);
        }
        $total = $query->count();
        $pages = max(1, (int) ceil($total / 25));
        $page = min($page, $pages);
        $items = $query->orderByDesc('created_at')->orderBy('id')->forPage($page, 25)
            ->get(['id','email','name','role'])->toArray();
        return compact('items', 'total', 'pages', 'page') + ['canRemove' => (bool) $actor->superUser];
    }

    public function removeAccount(CampaignUser $actor, string $id, array $data): void
    {
        if (!$actor->superUser || $actor->id === $id) {
            Access::reject(403, 'protected', 'Only the super admin can remove customers and partners.');
        }
        DB::transaction(function () use ($actor, $id, $data) {
            $this->lockActor($actor);
            $user = CampaignUser::whereKey($id)->where('role', $data['role'])->lockForUpdate()->first();
            if (!$user || $user->email !== $data['previous'] || str_starts_with($user->email, 'removed:')
                || in_array($user->email, [Access::OWNER, Access::DEMO], true)) {
                Access::reject(409, 'stale', 'Account unavailable. Refresh the list.');
            }
            if (DB::table('vouchers')->where(['user_id' => $id,'state' => 'available'])
                ->whereRaw('expires_at > UTC_TIMESTAMP(3)')->lockForUpdate()->first(['id'])) {
                Access::reject(409, 'active_voucher', 'Resolve active vouchers in Vouchers before removing this account.');
            }
            $contacts = DB::table('contacts')->where('user_id', $id);
            $addresses = $contacts->lockForUpdate()->pluck('value')->push(Str::after($user->email, 'tel:'))->unique();
            foreach ($addresses as $address) {
                if (PartnerDirectory::isAssigned($address)) {
                    Access::reject(409, 'branch_contact', 'Replace the matching partner, branch or shop contact in Partners first. It grants independent sign-in access.');
                }
            }
            $this->invalidate($id, $addresses->all());
            DB::table('phone_challenges')->where('user_id', $id)->whereNull('consumed_at')
                ->update(['consumed_at' => DB::raw('UTC_TIMESTAMP(3)')]);
            DB::table('partner_invitations')->where(['email' => $user->email,'state' => 'pending'])->update(['state' => 'revoked']);
            DB::table('memberships')->where('user_id', $id)->delete();
            $contacts->delete();
            DB::table('users')->where('id', $id)->update(['email' => 'removed:'.$id,'name' => 'Removed '.$user->role]);
            Access::audit($actor->id, $user->role.'.removed', $id);
        }, 3);
    }

    public function lookup(string $email): array
    {
        $role = CampaignUser::query()->where('email', $email)->value('role');
        if (!$role && \App\Services\Auth\PartnerDirectory::resolve($email)) {
            $role = 'partner';
        }
        if (!$role && DB::table('partner_invitations')->where(['email' => $email, 'state' => 'pending'])
            ->whereRaw('expires_at > UTC_TIMESTAMP(3)')->exists()) {
            $role = 'invited';
        }
        return ['role' => $role ?? 'none'];
    }

    private function encode(#[\SensitiveParameter] string $password): string
    {
        if (config('campaign.legacy') !== true) {
            if (!defined('PASSWORD_ARGON2ID')) {
                Access::reject(503, 'not_configured', 'Native staff passwords require Argon2id support.');
            }
            return password_hash($password, PASSWORD_ARGON2ID);
        }
        $process = new Process(['python3', '-I', base_path('tools/verify_scrypt.py')], null, [], null, 5);
        $process->setInput(json_encode([$password, null], JSON_THROW_ON_ERROR));
        $process->run();
        $hash = trim($process->getOutput());
        if (!$process->isSuccessful() || !preg_match('/^[a-f0-9]{32}:[a-f0-9]{128}$/D', $hash)) {
            Access::reject(503, 'not_configured', 'Staff credential service unavailable.');
        }
        return $hash;
    }

    // Recheck under a row lock after password hashing in case the actor was signed out.
    private function lockActor(CampaignUser $actor): void
    {
        $session = DB::table('sessions')->where(['user_id' => $actor->id, 'csrf_token' => $actor->csrf_token])
            ->whereRaw('expires_at>UTC_TIMESTAMP(3) AND authenticated_at>UTC_TIMESTAMP(3)-INTERVAL 15 MINUTE')
            ->sharedLock()->first(['user_id']);
        if (!$actor->staffAccess || !$session) {
            Access::reject(403, 'expired', 'Sign in again before managing users.');
        }
    }

    private function invalidate(string $id, array $emails): void
    {
        DB::table('sessions')->where('user_id', $id)->delete();
        DB::table('otp_challenges')->whereIn('email', $emails)->whereNull('consumed_at')
            ->update(['consumed_at' => DB::raw('UTC_TIMESTAMP(3)')]);
    }

    public function create(?CampaignUser $actor, string $email, #[\SensitiveParameter] string $password): void
    {
        if ($email === Access::DEMO || ($actor === null) !== ($email === Access::OWNER)) {
            Access::reject(403, 'reserved', 'Reserved account.');
        }
        $hash = $this->encode($password);
        try {
            DB::transaction(function () use ($actor, $email, $hash) {
                if ($actor) {
                    $this->lockActor($actor);
                }
                $id = (string) Str::uuid();
                DB::table('users')->insert([
                    'id' => $id, 'role' => 'admin', 'email' => $email,
                    'name' => $actor ? mb_substr($email, 0, 120) : 'Super Admin',
                ]);
                DB::table('staff_credentials')->insert(['user_id' => $id, 'password_hash' => $hash]);
                Access::audit($actor?->id ?? $id, 'admin.created', $id);
            }, 3);
        } catch (UniqueConstraintViolationException) {
            Access::reject(409, 'exists', match ($this->lookup($email)['role']) {
                'partner' => 'This email belongs to a partner. Use Partners → Team access for email or mobile sign-in.',
                'customer' => 'This email belongs to a customer. Customer sign-in uses a verification code. Use a separate email for staff access.',
                default => 'Administrator already registered. Refresh the list and search for this email.',
            });
        }
    }

    public function reset(CampaignUser $actor, string $id, #[\SensitiveParameter] string $password, bool $initial): void
    {
        $hash = $this->encode($password);
        DB::transaction(function () use ($actor, $id, $hash, $initial) {
            $this->lockActor($actor);
            $target = CampaignUser::query()->whereKey($id)->where('role', 'admin')->lockForUpdate()->first();
            if (!$target || str_starts_with($target->email, 'removed:')
                || ($target->email === Access::OWNER && (!$actor->superUser || $actor->id !== $id))) {
                Access::reject(403, 'protected', 'This account cannot be reset from your session.');
            }
            $credentials = DB::table('staff_credentials')->where('user_id', $id);
            if ($initial && (!$actor->superUser || in_array($target->email, [Access::DEMO, Access::OWNER], true))) {
                Access::reject(403, 'protected', 'Only the super admin can set an initial staff password.');
            }
            if ($credentials->lockForUpdate()->first(['user_id']) !== null) {
                if ($initial) {
                    Access::reject(409, 'stale', 'Password already set. Refresh the list.');
                }
                $credentials->update(['password_hash' => $hash]);
            } elseif ($initial) {
                DB::table('staff_credentials')->insert(['user_id' => $id, 'password_hash' => $hash]);
            } else {
                Access::reject(403, 'protected', 'This administrator has no password. Contact the super admin.');
            }
            $this->invalidate($id, [$target->email]);
            Access::audit($actor->id, $initial ? 'admin.password_set' : 'admin.password_reset', $id);
        }, 3);
    }

    public function change(CampaignUser $actor, string $id, array $data): void
    {
        try {
            DB::transaction(function () use ($actor, $id, $data) {
                $this->lockActor($actor);
                $query = DB::table('users')->where(['id' => $id, 'role' => 'admin']);
                $user = $query->lockForUpdate()->first();
                if (!$user || $user->email === Access::OWNER || $actor->id === $id || str_starts_with($user->email, 'removed:')) {
                    Access::reject(403, 'protected', 'You cannot change this administrator.');
                }
                if ($user->email !== $data['previous']) {
                    Access::reject(409, 'stale', 'Account changed. Refresh and try again.');
                }
                $remove = $data['action'] === 'remove';
                $email = $remove ? 'removed:'.$id : strtolower($data['email']);
                if (in_array($email, [Access::OWNER, Access::DEMO, $user->email], true)) {
                    Access::reject(422, 'reserved', 'Choose a different, non-reserved email.');
                }
                // Preserve the user ID referenced by audits and financial records.
                $query->update(['email' => $email, 'name' => $remove ? 'Removed administrator' : mb_substr($email, 0, 120)]);
                $this->invalidate($id, [$user->email, $email]);
                DB::table('contacts')->where(['user_id' => $id, 'kind' => 'email', 'value' => $user->email])->delete();
                if ($remove) {
                    DB::table('staff_credentials')->where('user_id', $id)->delete();
                    DB::table('admin_mfa')->where('user_id', $id)->delete();
                }
                Access::audit(
                    $actor->id,
                    $remove ? 'admin.removed' : 'admin.email_changed',
                    $id,
                    ['previous' => $user->email] + ($remove ? [] : ['email' => $email])
                );
            }, 3);
        } catch (UniqueConstraintViolationException) {
            Access::reject(409, 'exists', 'Email already registered.');
        }
    }
}
