<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Services\Auth\Access;
use App\Services\Auth\Challenges;
use App\Services\Auth\Contacts;
use App\Services\Auth\Sessions;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class ContactController
{
    public function __construct(private Sessions $sessions, private Contacts $contacts, private Challenges $challenges)
    {
    }

    public function index(Request $request): JsonResponse
    {
        $user = $this->sessions->current($request);
        return response()->json(DB::table('contacts')->where('user_id', $user->id)->get(['kind','value','verified_at']));
    }

    public function issue(Request $request): JsonResponse
    {
        $user = $this->sessions->current($request);
        $this->contacts->requireRecentEmail($user);
        $phone = Contacts::phone($request->validate(['phone' => 'required|string|max:30'])['phone']);
        Access::limit('bind:user:'.$user->id, 3, 3600);
        Access::limit('bind:phone:'.$phone, 1, 60);
        Access::limit('bind:ip:'.$request->attributes->get('campaign_ip'), 10);
        $id = Str::uuid()->toString();
        DB::transaction(function () use ($id, $phone, $user) {
            $code = (string)random_int(100000, 999999);
            DB::table('phone_challenges')->insert([
                'id' => $id, 'user_id' => $user->id, 'phone' => $phone, 'digest' => $this->challenges->digest($id, $code),
                'expires_at' => DB::raw('UTC_TIMESTAMP(3) + INTERVAL 5 MINUTE'),
            ]);
            $this->challenges->queue($id, $phone, 'sms', $code, true);
        });
        return response()->json(['challengeId' => $id,'message' => 'Verify the code sent to this number. Existing ownership conflicts require review.']);
    }

    public function verify(Request $request): JsonResponse
    {
        $user = $this->sessions->current($request);
        $this->contacts->requireRecentEmail($user);
        $data = $request->validate(['challengeId' => 'required|uuid','code' => 'required|string|digits:6']);
        Access::limit('bind:verify:'.$user->id, 20);
        $result = DB::transaction(function () use ($data, $user) {
            $challenge = $this->challenges->attempt($data['challengeId'], $user->id);
            if (!$challenge || !hash_equals($challenge->digest, $this->challenges->digest($challenge->id, $data['code']))) {
                return null;
            }
            $bound = $this->contacts->bind($user->id, 'phone', $challenge->phone);
            $this->challenges->consume($challenge->id, true);
            Access::audit($user->id, $bound ? 'contact.phone_verified' : 'contact.collision_review', $challenge->id, ['kind' => 'phone']);
            return $bound;
        });
        if ($result === null) {
            Access::reject(401, 'invalid_otp', 'Invalid or expired code.');
        }
        if (!$result) {
            Access::reject(409, 'contact_review_required', 'This contact requires support review. No account ownership was changed.');
        }
        return response()->json(['status' => 'verified']);
    }
}
