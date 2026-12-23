<?php

declare(strict_types=1);

use Illuminate\Database\QueryException;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Validation\ValidationException;
use Illuminate\Foundation\Configuration\Exceptions;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(api: __DIR__.'/../routes/api.php', then: function (): void {
        require __DIR__.'/../routes/frontend.php';
    })
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->trimStrings(except: ['pin', 'branch.pin', 'secret', 'previous']);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        // SQL exceptions may contain raw outbox payloads, session tokens or contact data.
        $exceptions->report(function (QueryException $error): bool {
            Log::error('Campaign database operation failed', ['sqlstate' => $error->getCode()]);
            return false;
        });
        $exceptions->render(function (QueryException $error, Request $request) {
            return response()->json([
                'status' => 'error', 'error' => 'temporarily_unavailable',
                'message' => 'Service temporarily unavailable. Please retry.',
            ], 503, ['Cache-Control' => 'no-store']);
        });
        $exceptions->render(function (ValidationException $error) {
            return response()->json([
                'status' => 'error', 'error' => 'invalid_fields',
                'fields' => array_keys($error->errors()), 'message' => 'Check the submitted fields.',
            ], 422, ['Cache-Control' => 'no-store']);
        });
        $exceptions->shouldRenderJsonWhen(fn () => true);
    })
    ->create();
