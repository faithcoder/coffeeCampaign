<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Services\Auth\Access;
use App\Services\Counter\Queue;
use App\Services\Counter\Redemptions;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class RedemptionController
{
    public function create(Request $request, Redemptions $service): JsonResponse
    {
        $input = $request->validate([
            'voucherId' => 'required|uuid','outletId' => 'required|uuid',
            'bill' => 'required|string','acknowledged' => 'required|boolean:strict',
        ]);
        $actor = $request->user();
        Access::limit('intent:'.$actor->id, 10);
        return response()->json($service->create($actor->id, $input), 201);
    }

    public function confirm(Request $request, Redemptions $service, string $id): JsonResponse
    {
        $data = $request->validate(['idempotencyKey' => 'required|uuid','pin' => 'sometimes|required|string|max:128']);
        if (array_diff(array_keys($request->all()), ['idempotencyKey','pin'])) {
            Access::reject(422, 'invalid_fields', 'Confirm the original bill and outlet.');
        }
        $actor = $request->user();
        Access::limit('pin:ip:'.$request->attributes->get('campaign_ip'), 15);
        Access::limit('pin:user:'.$actor->id, 10);
        return response()->json($service->confirm($actor, $id, $data['idempotencyKey'], $data['pin'] ?? null));
    }

    public function status(Request $request, Queue $queue, string $id): JsonResponse
    {
        return response()->json($queue->status($request->user(), $id));
    }

    public function pending(Request $request, Queue $queue): JsonResponse
    {
        return response()->json($queue->pending($request->user()));
    }

    public function history(Request $request, Queue $queue): JsonResponse
    {
        return response()->json($queue->history($request->user()));
    }
}
