<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Models\CampaignUser;
use App\Services\Auth\Access;
use App\Services\Finance\Evidence;
use Illuminate\Database\Query\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\StreamedResponse;

final class ReceiptController
{
    private function authorize(CampaignUser $user, string $id, bool $lock = false): void
    {
        $query = DB::table('redemptions as r')->where('r.id', $id);
        if ($user->role === 'partner') {
            $query->join('memberships as m', 'm.outlet_id', '=', 'r.outlet_id')->where('m.user_id', $user->id);
        } else {
            $query->where('r.user_id', $user->id);
        }
        if (!($lock ? $query->sharedLock() : $query)->first(['r.id'])) {
            Access::reject(404, 'not_found', 'Receipt not found.');
        }
    }

    private function latest(string $id): Builder
    {
        return DB::table('receipts')->where('redemption_id', $id)->orderByDesc('created_at')->orderByDesc('id');
    }

    public function status(Request $request, string $id): JsonResponse
    {
        $this->authorize($request->user(), $id);
        return response()->json(['status' => $this->latest($id)->value('status') ?? 'missing']);
    }

    public function image(Request $request, Evidence $files, string $id): StreamedResponse
    {
        $row = DB::table('receipts')->find($id) ?? Access::reject(404, 'not_found', 'Receipt not found.');
        if ($request->user()->role !== 'admin') {
            $this->authorize($request->user(), $row->redemption_id);
        }
        return $files->read('receipts', $row->filename);
    }

    public function submit(Request $request, Evidence $files, string $id): JsonResponse
    {
        $actor = $request->user();
        $this->authorize($actor, $id);
        Access::limit('upload:'.$actor->id, 20, 3600);
        $data = $request->validate(['receipt' => 'required|file|max:10240']);
        if (count($request->all()) !== 1) {
            Access::reject(422, 'invalid_fields', 'Choose one receipt.');
        }
        $receipt = $files->store('receipts', $data['receipt'], function ($key, $filename) use ($id, $actor) {
            $entry = DB::table('settlement_entries')->where('redemption_id', $id)->lockForUpdate()->first();
            $this->authorize($actor, $id, true);
            $latest = $this->latest($id)->lockForUpdate()->first();
            if (!$entry || $entry->receipt_approved || ($latest && !in_array($latest->status, ['disputed', 'resubmission_required'], true))) {
                Access::reject(409, 'receipt_exists', 'A receipt is already submitted or reviewed.');
            }
            DB::table('receipts')->insert(['id' => $key, 'redemption_id' => $id, 'filename' => $filename]);
            Access::audit($actor->id, 'receipt.submitted', $key, ['redemptionId' => $id]);
        });
        return response()->json(['id' => $receipt, 'status' => 'submitted'], 201);
    }

    public function review(Request $request, string $id): JsonResponse
    {
        $data = $request->validate([
            'status' => 'required|in:approved,disputed,rejected,resubmission_required',
            'reason' => 'required|string|min:3|max:500',
        ]);
        DB::transaction(function () use ($request, $id, $data) {
            $visit = DB::table('receipts')->where('id', $id)->value('redemption_id')
                ?? Access::reject(404, 'not_found', 'Receipt not found.');
            $entry = DB::table('settlement_entries')->where('redemption_id', $visit)->lockForUpdate()->first();
            $latest = $this->latest($visit)->lockForUpdate()->first();
            if (!$entry || $latest?->id !== $id || $latest->status !== 'submitted') {
                Access::reject(409, 'already_reviewed', 'Only the latest submitted receipt can be reviewed.');
            }
            if (DB::table('payout_items')->where('redemption_id', $visit)->exists()) {
                Access::reject(409, 'already_allocated', 'Resolve the payout reservation first.');
            }
            DB::table('receipts')->where('id', $id)->update(['status' => $data['status'], 'review_reason' => $data['reason']]);
            DB::table('settlement_entries')->where('id', $entry->id)->update(['receipt_approved' => $data['status'] === 'approved']);
            Access::audit($request->user()->id, 'receipt.review', $id, $data);
        }, 3);
        return response()->json(['status' => $data['status']]);
    }
}
