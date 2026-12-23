<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Services\CampaignSchema;
use Illuminate\Http\JsonResponse;
use Throwable;

final class ProbeController
{
    public function health(): JsonResponse
    {
        return response()->json([
            'status' => 'ok',
            'mode' => 'test',
            'milestone' => app()->environment('enhance') ? 'enhance-test' : 'development',
            'liveEnabled' => false,
        ])->header('Cache-Control', 'no-store');
    }

    public function ready(CampaignSchema $schema): JsonResponse
    {
        try {
            $schema->verify();
            return response()->json(['status' => 'ready'])->header('Cache-Control', 'no-store');
        } catch (Throwable) {
            return response()->json(['status' => 'unavailable'], 503)->header('Cache-Control', 'no-store');
        }
    }
}
