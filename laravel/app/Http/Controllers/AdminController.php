<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Services\Admin\Analytics;
use App\Services\Auth\Access;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

final class AdminController
{
    public function clientIp(Request $request): JsonResponse
    {
        if (!$request->user()->superUser) {
            Access::reject(403, 'forbidden', 'Owner access required.');
        }
        return response()->json([
            'mode' => config('campaign.ip_mode'),
            'clientIp' => $request->attributes->get('campaign_ip'),
        ]);
    }

    public function dashboard(Request $request, Analytics $analytics): JsonResponse
    {
        $data = $request->validate(['hours' => 'sometimes|in:24,168,720']);
        return response()->json($analytics->dashboard((int) ($data['hours'] ?? 24)));
    }

    public function overview(): JsonResponse
    {
        return response()->json([
            'vouchers' => DB::table('vouchers')->count(),
            'redemptions' => DB::table('redemptions')->selectRaw('COUNT(*) AS total,COALESCE(SUM(discount_poisha),0) AS payable')->first(),
            'pendingReceipts' => DB::table('receipts')->where('status', 'submitted')->count(),
        ]);
    }

    public function rename(Request $request, string $id): JsonResponse
    {
        $rules = ['name' => 'required|string|max:120', 'previous' => 'present|nullable|string|max:120', 'reason' => 'required|string|min:3|max:255'];
        if (array_diff_key($request->all(), $rules)) {
            Access::reject(422, 'invalid_fields', 'Unexpected customer fields.');
        }
        $data = $request->validate($rules);
        DB::transaction(function () use ($request, $id, $data) {
            $query = DB::table('users')->where(['role' => 'customer', 'id' => $id]);
            if ($query->lockForUpdate()->value('name') !== ($data['previous'] ?? '')) {
                Access::reject(409, 'changed', 'This customer changed. Reload before saving.');
            }
            $query->update(['name' => $data['name']]);
            Access::audit($request->user()->id, 'customer.renamed', $id, ['reason' => $data['reason']]);
        }, 3);
        return response()->json(['message' => 'Customer name saved.']);
    }
}
