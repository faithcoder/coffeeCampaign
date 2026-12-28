<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Services\Campaigns\Catalog;
use App\Services\Counter\Team;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

final class TeamController
{
    public function __construct(private Team $team)
    {
    }

    public function invitations(): JsonResponse
    {
        $rows = DB::table('partner_invitations')->selectRaw("id,email,name,expires_at,created_at,
            IF(state='pending' AND expires_at<=UTC_TIMESTAMP(3),'expired',state) AS state")
            ->orderByDesc('created_at')->limit(200)->get();
        return response()->json($rows->map(fn ($row) => Catalog::dates((array)$row)));
    }

    public function members(Request $request): JsonResponse
    {
        $branch = $request->validate(['outletId' => 'sometimes|uuid'])['outletId'] ?? null;
        return response()->json(DB::table('memberships as m')->join('users as u', 'u.id', '=', 'm.user_id')
            ->join('outlets as o', 'o.id', '=', 'm.outlet_id')->join('partners as p', 'p.id', '=', 'o.partner_id')
            ->when($branch, fn ($query) => $query->where('o.id', $branch))
            ->where('o.archived', 0)->orderBy('u.email')->orderBy('o.name')
            ->get([DB::raw('IF(o.active AND o.phone_verified, o.phone, NULL) AS shop_phone'),
                DB::raw("(SELECT GROUP_CONCAT(value ORDER BY value) FROM contacts WHERE user_id=u.id AND kind='phone') AS login_phones"),
                'm.manages_business','u.id as user_id','u.email','u.name','o.id as outlet_id','o.name as outlet_name','p.name as partner_name']));
    }

    public function invite(Request $request): JsonResponse
    {
        $data = $request->validate([
            'email' => 'required|string|email:filter|max:254', 'name' => 'required|string|max:120',
            'outletIds' => 'required|array|list|min:1|max:200','outletIds.*' => 'required|uuid',
            'managesBusiness' => 'sometimes|boolean:strict',
        ]);
        return response()->json(['id' => $this->team->invite($request->user()->id, $data),'status' => 'pending'], 201);
    }

    public function change(Request $request, string $id, string $action): JsonResponse
    {
        $reason = $action === 'revoke' ? $request->validate(['reason' => 'required|string|min:3|max:255'])['reason'] : null;
        return response()->json($this->team->change($request->user()->id, $id, $action, $reason));
    }

    public function phone(Request $request): JsonResponse
    {
        $data = $request->validate([
            'userId' => 'required|uuid',
            'outletId' => 'required|uuid',
            'phone' => ['required', 'string', 'regex:/^\+8801[3-9][0-9]{8}$/D'],
            'link' => 'required|boolean:strict',
            'confirmed' => 'required|boolean:strict|accepted',
        ]);
        $this->team->loginPhone($request->user()->id, $data);
        return response()->json(['linked' => $data['link']]);
    }

    public function membership(Request $request, string $action): JsonResponse
    {
        $rules = ['userId' => 'required|uuid','outletId' => 'required|uuid','reason' => 'required|string|min:3|max:255'];
        if ($action === 'manager') {
            $rules['enabled'] = 'required|boolean:strict';
        }
        $this->team->membership($request->user()->id, $action, $request->validate($rules));
        return response()->json(['status' => $action === 'manager' ? 'saved' : 'removed']);
    }
}
