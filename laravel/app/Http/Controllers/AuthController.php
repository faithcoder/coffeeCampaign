<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Models\CampaignUser;
use App\Services\Auth\Access;
use App\Services\Auth\Sessions;
use App\Services\Auth\SignIn;
use App\Services\Auth\Staff;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

final class AuthController
{
    public function issue(Request $request, SignIn $signIn): JsonResponse
    {
        $data = $request->validate([
            'portal' => 'sometimes|string|in:partner',
            'contact' => 'required_without:email|string|max:254',
            'email' => 'required_without:contact|string|max:254',
            'invitationToken' => ['sometimes','string','regex:/^[a-f0-9]{64}$/D'],
        ]);
        return response()->json($signIn->issue(
            $data['contact'] ?? $data['email'],
            $data['invitationToken'] ?? null,
            $request->attributes->get('campaign_ip'),
            isset($data['portal'])
        ));
    }

    public function verify(Request $request, SignIn $signIn): JsonResponse
    {
        $data = $request->validate(['challengeId' => 'required|uuid','code' => 'required|string|digits:6','mfaCode' => 'nullable|string|max:6']);
        return $signIn->verify($request, $data['challengeId'], $data['code'], $data['mfaCode'] ?? '');
    }

    public function password(Request $request, Staff $staff): JsonResponse
    {
        $data = $request->validate(['email' => 'required|string|email:filter|max:254','password' => 'required|string|min:12|max:128','superLogin' => 'required|boolean:strict']);
        return $staff->login($request, strtolower($data['email']), $data['password'], $data['superLogin']);
    }

    public function demo(Request $request, Sessions $sessions): JsonResponse
    {
        if ($request->isMethod('GET')) {
            return response()->json(['enabled' => $sessions->localAllowed($request)]);
        }
        if (!$sessions->localAllowed($request) || $request->all() !== ['email' => Access::DEMO]) {
            Access::reject(403, 'disabled', 'Local sign-in is disabled.');
        }
        return DB::transaction(function () use ($request, $sessions) {
            $user = CampaignUser::where(['email' => Access::DEMO,'role' => 'admin'])->lockForUpdate()->first();
            if (!$user) {
                Access::reject(403, 'unavailable', 'The demo administrator is unavailable.');
            }
            Access::audit($user->id, 'admin.local_sign_in', $user->id);
            return $sessions->start($request, $user->id, 'local_admin');
        });
    }

    public function me(Request $request, Sessions $sessions): JsonResponse
    {
        $user = $sessions->current($request);
        $data = $user->only(['id','name','email','role','staffAccess','superUser','localInbox']);
        if ($user->directoryBranches) {
            $data['directoryOnly'] = !DB::table('memberships')->where('user_id', $user->id)->exists();
            if (str_starts_with($user->email, 'tel:')) {
                $data['email'] = '';
            }
        }
        if ($user->role === 'customer') {
            $phone = DB::table('vouchers as v')->join('invoice_requests as i', 'i.id', '=', 'v.request_id')
                ->where('v.user_id', $user->id)->where('i.phone_unverified', '<>', '')
                ->orderByDesc('v.created_at')->orderByDesc('v.id')->value('i.phone_unverified');
            if ($phone) {
                $data['invoicePhone'] = $phone;
            }
        }
        return response()->json(['user' => $data,'csrf' => $user->csrf_token,'mode' => 'test']);
    }

    public function logout(Request $request, Sessions $sessions): JsonResponse
    {
        $sessions->current($request);
        return $sessions->logout($request);
    }
}
