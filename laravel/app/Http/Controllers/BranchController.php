<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Services\Auth\Access;
use App\Services\Auth\Contacts;
use App\Services\Counter\Branches;
use App\Services\Counter\BranchSettings;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class BranchController
{
    public function __construct(private BranchSettings $settings)
    {
    }

    public function index(Request $request, Branches $branches): JsonResponse
    {
        return response()->json($branches->managed($request->user(), $request->is('api/outlets')));
    }

    public function save(Request $request, string $id): JsonResponse
    {
        $data = $request->validate([
            'name' => 'required|string|max:120','address' => 'required|string|min:3|max:500',
            'active' => 'required|boolean:strict','revision' => 'required|integer:strict|min:1',
            'opensAt' => 'nullable|date_format:H:i','closesAt' => 'nullable|date_format:H:i',
            'latitude' => 'nullable|numeric|between:-90,90','longitude' => 'nullable|numeric|between:-180,180',
        ]);
        foreach ([['opensAt','closesAt'],['latitude','longitude']] as [$first,$second]) {
            if (isset($data[$first]) !== isset($data[$second]) || array_key_exists($first, $data) !== array_key_exists($second, $data)) {
                Access::reject(422, 'invalid_fields', 'Provide both values or leave both blank.');
            }
        }
        $this->settings->edit($request->user(), $id, $data);
        return response()->json(['status' => 'saved']);
    }

    public function pin(Request $request, string $id): JsonResponse
    {
        $pin = $request->validate(['pin' => 'required|string|max:128'])['pin'];
        $this->settings->rotate($request->user(), $id, $pin);
        return response()->json(['status' => 'rotated']);
    }

    public function phone(Request $request, string $id): JsonResponse
    {
        $phone = Contacts::phone($request->validate(['phone' => 'required|string|max:30'])['phone']);
        $challenge = $this->settings->requestPhone($request->user(), $id, $phone, $request->attributes->get('campaign_ip'));
        return response()->json([
            'challengeId' => $challenge,
            'message' => 'Verify the new shop number. The current verified contact stays active until verification succeeds.',
        ]);
    }

    public function verify(Request $request, string $id): JsonResponse
    {
        $data = $request->validate(['challengeId' => 'required|uuid','code' => 'required|string|digits:6']);
        $this->settings->verify($request->user(), $id, $data['challengeId'], $data['code']);
        return response()->json(['status' => 'verified']);
    }

    public function standee(Request $request, string $id): JsonResponse
    {
        return response()->json($this->settings->standee($request->user(), $id));
    }
}
