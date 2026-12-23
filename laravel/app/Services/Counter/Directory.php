<?php

declare(strict_types=1);

namespace App\Services\Counter;

use App\Services\Auth\Access;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class Directory
{
    public function __construct(private Branches $branches)
    {
    }

    private function fields(array $data): array
    {
        return [
            'name' => $data['name'], 'admin_name' => $data['admin_name'] ?? '',
            'admin_email' => $data['admin_email'] ?? '', 'admin_phone' => $data['admin_phone'] ?? '',
        ];
    }

    public function partner(string $id, bool $lock = false): object
    {
        $query = DB::table('partners')->where(['id' => $id,'archived' => 0])
            ->select('id', 'name', 'admin_name', 'admin_email', 'admin_phone');
        return ($lock ? $query->lockForUpdate() : $query)->first()
            ?? Access::reject(404, 'missing', 'Partner unavailable.');
    }

    public function create(string $actor, array $data): array
    {
        return DB::transaction(function () use ($actor, $data) {
            if (isset($data['partnerId'])) {
                $partner = $this->partner($data['partnerId'], true);
                $branch = $this->branches->add($partner->id, $data);
                Access::audit($actor, 'outlet.created', $branch['id'], ['partnerId' => $partner->id]);
                return $branch;
            }
            $id = (string)Str::uuid();
            DB::table('partners')->insert(['id' => $id] + $this->fields($data));
            if (isset($data['branch'])) {
                $this->branches->add($id, $data['branch']);
            }
            Access::audit($actor, 'partner.created', $id);
            return compact('id');
        }, 3);
    }

    public function update(string $actor, string $id, array $data): void
    {
        DB::transaction(function () use ($actor, $id, $data) {
            $this->partner($id, true);
            $branch = $data['branchId'] ?? null;
            $outlets = DB::table('outlets')->where(['partner_id' => $id,'archived' => 0]);
            if ($branch && !$outlets->where('id', $branch)->lockForUpdate()->first()) {
                Access::reject(404, 'missing', 'Branch unavailable.');
            }
            $partner = DB::table('partners')->where('id', $id);
            if ($data['action'] === 'remove') {
                $outlets->increment('revision', 1, ['archived' => 1,'active' => 0]);
                if (!$branch) {
                    $partner->update(['archived' => 1]);
                }
            } elseif ($branch) {
                $outlets->increment('revision', 1, $this->fields($data) + array_intersect_key($data, ['address' => true]));
            } else {
                $partner->update($this->fields($data));
            }
            Access::audit($actor, 'directory.'.$data['action'], $branch ?? $id, ['partnerId' => $id]);
        }, 3);
    }

    public function manage(string $actor, string $id, array $data): void
    {
        DB::transaction(function () use ($actor, $id, $data) {
            $access = DB::table('memberships as m')->join('outlets as o', 'o.id', '=', 'm.outlet_id')
                ->where(['m.user_id' => $actor,'o.partner_id' => $id,'o.archived' => 0,'m.manages_business' => 1])->sharedLock()->first();
            if (!$access) {
                Access::reject(403, 'forbidden', 'Business manager access required.');
            }
            $partner = $this->partner($id, true);
            if ($data['action'] === 'rename') {
                if ($data['previous'] !== $partner->name) {
                    Access::reject(409, 'stale', 'The business name changed. Reload before saving.');
                }
                DB::table('partners')->where('id', $id)->update(['name' => $data['name']]);
                Access::audit($actor, 'partner.renamed', $id, ['previous' => $partner->name,'name' => $data['name']]);
                return;
            }
            $branch = $this->branches->add($id, $data, false);
            DB::table('memberships')->insert(['user_id' => $actor,'outlet_id' => $branch['id']]);
            Access::audit($actor, 'outlet.created', $branch['id'], ['partnerId' => $id]);
        }, 3);
    }
}
