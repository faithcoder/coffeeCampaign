<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Services\Admin\AuditDetail;
use App\Services\Auth\Access;
use App\Services\Campaigns\InvoiceIntake;
use App\Services\Campaigns\UnsignedInbox;
use App\Services\Campaigns\Upmind;
use App\Services\Campaigns\VoucherIssuer;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Validation\ValidationException;
use Throwable;

final class InvoiceController
{
    public function resend(Request $request, string $id, VoucherIssuer $issuer): JsonResponse
    {
        if (!$request->user()->staffAccess) {
            Access::reject(403, 'staff_only', 'Sign in with an administrator password.');
        }
        $data = $request->validate(['channel' => 'required|in:email,sms', 'reason' => 'required|string|min:3|max:255',
            'requestId' => 'required|uuid']);
        return response()->json($issuer->resend($id, $request->user()->id, $data));
    }

    public function receive(Request $request, InvoiceIntake $intake, UnsignedInbox $inbox): JsonResponse
    {
        // A sync intent is part of the signed bytes. Never downgrade it to public collection.
        if ($request->routeIs('invoice.paid') && $request->isJson()
            && strlen($request->getContent()) <= 32768
            && array_key_exists('purpose', $request->json()->all())) {
            return $this->submit($request, $inbox, true);
        }
        if (UnsignedInbox::handles($request)) {
            return $this->submit($request, $inbox);
        }

        $start = hrtime(true);
        $status = 503;
        try {
            Access::limit('integration:'.$request->attributes->get('campaign_ip'), 60, 60);
            if (!$request->isJson() || strlen($request->getContent()) > 32768) {
                Access::reject(400, 'invalid_request', 'A JSON invoice is required.');
            }
            // Laravel's normal input middleware trims strings. Verify the original JSON values.
            $paid = $request->routeIs('invoice.paid');
            if ($paid) {
                Upmind::authenticate($request);
            }
            $data = $intake->validate($request->getContent(), (string)config('campaign.upmind_key'), $paid);
            [$status,$body] = $intake->receive($data);
            return response()->json($body, $status);
        } catch (HttpResponseException $error) {
            $status = $error->getResponse()->getStatusCode();
            throw $error;
        } catch (ValidationException $error) {
            $status = 422;
            throw $error;
        } finally {
            $result = match ($status) {
                201 => 'issued', 202 => 'pending_review', 200 => 'processed',
                401 => 'signature_rejected', 429 => 'rate_limited', default => 'error',
            };
            try {
                Access::audit(null, 'upmind.request', 'issuance', [
                    'status' => $status,'result' => $result,'elapsedMs' => (int)((hrtime(true) - $start) / 1000000),
                ]);
            } catch (Throwable) {
                Log::warning('Could not record invoice submission outcome.');
            }
        }
    }

    public function decide(Request $request, InvoiceIntake $intake, string $id): JsonResponse
    {
        $data = $request->validate(['decision' => 'required|in:approve,reject','reason' => 'required|string|min:3|max:255']);
        return response()->json($intake->decide($request->user()->id, $id, $data['decision'], $data['reason']));
    }

    private function submit(Request $request, UnsignedInbox $inbox, bool $signed = false): JsonResponse
    {
        if ($signed && (config('campaign.intake') !== true || config('campaign.mode') !== 'test')) {
            Access::reject(503, 'not_configured', 'Signed sync is disabled.');
        }
        $bucket = $signed ? 'signed-sync' : 'unsigned';
        Access::limit($bucket.':'.$request->attributes->get('campaign_ip'), 30, 60);
        if (!$request->isJson() || strlen($request->getContent()) > 8192 || $request->query->count()) {
            Access::reject(400, 'invalid_request', 'Send a JSON object of at most 8 KB without query parameters.');
        }
        $body = json_decode($request->getContent(), true, 8);
        if (!is_array($body) || array_is_list($body)) {
            Access::reject(400, 'invalid_request', 'Send a JSON object.');
        }
        if ($signed) {
            Upmind::authenticate($request);
            if (($body['purpose'] ?? null) !== 'customer_sync') {
                Access::reject(422, 'invalid_purpose', 'Unknown submission purpose.');
            }
        }
        Access::limit($bucket.'-total', 120, 60);
        $inbox->accept($body, $signed);
        return response()->json(['status' => $signed ? 'received' : 'unverified'], 202);
    }

    public function activity(Request $request, UnsignedInbox $inbox): JsonResponse
    {
        $events = DB::table('audit_events')->where('action', 'upmind.request')
            ->orderByDesc('created_at')->orderByDesc('id')->limit(30)->get(['id','created_at','detail']);
        foreach ($events as $event) {
            $event->detail = AuditDetail::read($event->detail);
            $event->created_at = \Carbon\CarbonImmutable::parse($event->created_at, 'UTC')->toISOString();
        }
        return response()->json([
            'unsignedEnabled' => UnsignedInbox::enabled(),
            'submissions' => $request->user()->superUser ? $inbox->records() : null,
            'configured' => config('campaign.intake') === true,
            'apiVersion' => 2, 'webhook' => config('campaign.callback_enabled') === true,
            'voucherEmailOwner' => config('campaign.email_owner'), 'events' => $events,
        ]);
    }
}
