<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Services\Admin\AuditDetail;
use App\Services\Auth\Access;
use App\Services\Campaigns\InvoiceIntake;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Validation\ValidationException;
use Throwable;

final class InvoiceController
{
    public function receive(Request $request, InvoiceIntake $intake): JsonResponse
    {
        $start = hrtime(true);
        $status = 503;
        try {
            Access::limit('integration:'.$request->attributes->get('campaign_ip'), 60, 60);
            if (!$request->isJson() || strlen($request->getContent()) > 32768) {
                Access::reject(400, 'invalid_request', 'A JSON invoice is required.');
            }
            // Laravel's normal input middleware trims strings. Verify the original JSON values.
            $data = $intake->validate($request->getContent(), config('campaign.signing'));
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

    public function activity(): JsonResponse
    {
        $events = DB::table('audit_events')->where('action', 'upmind.request')
            ->orderByDesc('created_at')->orderByDesc('id')->limit(30)->get(['id','created_at','detail']);
        foreach ($events as $event) {
            $event->detail = AuditDetail::read($event->detail);
            $event->created_at = \Carbon\CarbonImmutable::parse($event->created_at, 'UTC')->toISOString();
        }
        return response()->json([
            'configured' => config('campaign.intake') === true,
            'voucherEmailOwner' => config('campaign.email_owner'), 'events' => $events,
        ]);
    }
}
