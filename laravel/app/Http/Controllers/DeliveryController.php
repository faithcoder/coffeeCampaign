<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Services\Auth\Access;
use App\Services\Campaigns\Catalog;
use App\Services\Delivery\TestWorker;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

final class DeliveryController
{
    public function inbox(Request $request): JsonResponse
    {
        if (!$request->user()->localInbox) {
            Access::reject(403, 'local_only', 'Use the local demo administrator.');
        }
        $params = $request->validate(['page' => 'required|integer|between:1,100000', 'q' => 'nullable|string|max:150']);
        $query = DB::table('delivery_outbox');
        if (($params['q'] ?? '') !== '') {
            $query->whereRaw("LOCATE(LOWER(?),LOWER(CONCAT_WS(' ',kind,JSON_UNQUOTE(JSON_EXTRACT(payload,'$.to')),JSON_UNQUOTE(JSON_EXTRACT(payload,'$.template')),JSON_UNQUOTE(JSON_EXTRACT(payload,'$.invoiceNumber')))))>0", [$params['q']]);
        }
        $total = $query->count();
        $items = $query->selectRaw('id,kind,state,payload,COALESCE(queued_at,next_run) AS created_at')
            ->orderByDesc('created_at')->orderByDesc('id')->forPage((int) $params['page'], 10)->get()->map(function ($row) {
                $p = json_decode($row->payload, true, flags: JSON_THROW_ON_ERROR);
                unset($row->payload);
                $row->recipient = $p['to'] ?? $p['invoiceNumber'] ?? null;
                $row->template = $p['template'] ?? $p['event'] ?? null;
                $row->message = $row->kind === 'upmind'
                    ? json_encode(array_intersect_key($p, array_flip(['event', 'invoiceNumber', 'voucher', 'redemption'])), JSON_PRETTY_PRINT)
                    : ($p['message'] ?? (isset($p['code']) ? 'Test verification code '.$p['code'] : ''));
                return Catalog::dates((array) $row);
            });
        return response()->json(compact('total', 'items'));
    }

    private function summary(object $row): array
    {
        $p = json_decode($row->payload, true, flags: JSON_THROW_ON_ERROR);
        unset($row->payload);
        $row->confirmed = (bool) ($p['receiptConfirmed'] ?? false);
        if (isset($row->kind)) {
            $row->recipient = $p['to'] ?? null;
            $row->subject = $row->kind === 'upmind' ? 'Callback' : ($p['subject'] ?? 'Hosting.com · '.str_replace('_', ' ', $p['template'] ?? 'Campaign'));
            $row->transport = isset($p['_destination']) ? 'HTTPS webhook' : ($p['transport'] ?? 'Local');
        }
        return Catalog::dates((array) $row);
    }

    public function index(Request $request): JsonResponse
    {
        $params = $request->validate(['q' => 'nullable|string|max:150', 'page' => 'sometimes|integer|between:1,1000000', 'state' => 'sometimes|in:all,failed,pending,leased,delivered']);
        $query = DB::table('delivery_outbox as d')->leftJoin('redemptions as r', 'd.delivery_key', '=', DB::raw("CONCAT('redemption:',r.id)"));
        if (($params['state'] ?? 'all') !== 'all') {
            $query->where('d.state', $params['state']);
        }
        if (($params['q'] ?? '') !== '') {
            // Search only the metadata displayed in the list. Never match OTPs or message bodies.
            $query->whereRaw(<<<'SQL'
                LOCATE(LOWER(?), LOWER(CONCAT_WS(' ', d.id, d.kind,
                    JSON_UNQUOTE(JSON_EXTRACT(d.payload, '$.to')),
                    IF(JSON_CONTAINS_PATH(d.payload, 'one', '$._destination'), 'HTTPS webhook',
                        COALESCE(JSON_UNQUOTE(JSON_EXTRACT(d.payload, '$.transport')), 'Local')),
                    IF(d.kind = 'upmind', 'Callback', COALESCE(JSON_UNQUOTE(JSON_EXTRACT(d.payload, '$.subject')),
                        CONCAT('Hosting.com · ', REPLACE(COALESCE(JSON_UNQUOTE(JSON_EXTRACT(d.payload, '$.template')), 'Campaign'), '_', ' '))))
                ))) > 0
                SQL, [$params['q']]);
        }
        $jobs = $query->selectRaw('d.payload,d.id,d.kind,d.state,d.attempts,d.last_error,d.next_run,d.lease_until,d.created_at,r.reference,r.refund_sync')
            ->orderByRaw("FIELD(d.state,'failed','leased','pending','delivered')")->orderByDesc('d.created_at')->orderBy('d.id')
            ->offset((($params['page'] ?? 1) - 1) * 20)->limit(21)->get();
        return response()->json(['more' => $jobs->count() > 20, 'jobs' => $jobs->take(20)->map(fn ($row) => $this->summary($row))]);
    }

    public function status(string $id): JsonResponse
    {
        $row = DB::table('delivery_outbox')->where('id', $id)->first(['state', 'attempts', 'next_run', 'lease_until', 'last_error', 'payload'])
            ?? Access::reject(404, 'missing', 'Delivery unavailable.');
        return response()->json($this->summary($row));
    }

    public function attempts(string $id): JsonResponse
    {
        return response()->json(DB::table('delivery_attempts')->where('job_id', $id)->orderByDesc('started_at')
            ->get(['attempt_no', 'started_at', 'finished_at', 'outcome', 'http_status', 'retry_at'])
            ->map(fn ($row) => Catalog::dates((array) $row)));
    }

    public function process(Request $request, TestWorker $worker): JsonResponse
    {
        Access::limit('manual-worker:'.$request->user()->id, 12, 60);
        return response()->json(['processed' => $worker->run()['processed']]);
    }

    public function confirm(Request $request, string $id): JsonResponse
    {
        if (!$request->user()->staffAccess) {
            Access::reject(403, 'staff_required', 'Sign in with an administrator password.');
        }
        DB::transaction(function () use ($request, $id) {
            $query = DB::table('delivery_outbox')->where(['id' => $id, 'kind' => 'sms', 'state' => 'delivered']);
            $p = json_decode($query->lockForUpdate()->value('payload') ?? '{}', true, flags: JSON_THROW_ON_ERROR);
            if (($p['transport'] ?? '') !== 'BulkSMSBD' || ($p['template'] ?? '') !== 'delivery_test') {
                Access::reject(409, 'invalid_state', 'Select an accepted test SMS.');
            }
            if (empty($p['receiptConfirmed'])) {
                $p['receiptConfirmed'] = true;
                $query->update(['payload' => json_encode($p, JSON_THROW_ON_ERROR)]);
                Access::audit($request->user()->id, 'sms.receipt_confirmed', $id);
            }
        });
        return response()->json(['confirmed' => true]);
    }

    public function resend(Request $request, string $id): JsonResponse
    {
        $reason = $request->validate(['reason' => 'required|string|min:3|max:255'])['reason'];
        DB::transaction(function () use ($request, $id, $reason) {
            $query = DB::table('delivery_outbox')->where('id', $id);
            $job = $query->lockForUpdate()->first();
            if (!$job || $job->state !== 'failed' || preg_match('/^(otp|bind|outlet-phone|invitation|invite-resend):/', $job->delivery_key)
                || isset(json_decode($job->payload)->transport)) {
                Access::reject(409, 'invalid_state', 'Retry failed local messages only. Request fresh codes or resend from Team access.');
            }
            $query->update(['state' => 'pending', 'attempts' => 0, 'last_error' => null, 'next_run' => DB::raw('UTC_TIMESTAMP(3)')]);
            Access::audit($request->user()->id, 'delivery.resend', $id, ['reason' => $reason, 'previousAttempts' => $job->attempts]);
        });
        return response()->json(['state' => 'pending'], 202);
    }
}
