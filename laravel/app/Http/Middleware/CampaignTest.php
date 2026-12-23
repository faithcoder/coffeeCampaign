<?php

declare(strict_types=1);

namespace App\Http\Middleware;

use App\Services\Auth\Access;
use App\Services\Auth\ClientAddress;
use App\Services\CampaignSchema;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Symfony\Component\HttpFoundation\Response;
use Throwable;

final class CampaignTest
{
    public function __construct(private CampaignSchema $schema, private ClientAddress $addresses)
    {
    }

    public function handle(Request $request, Closure $next): Response
    {
        $origin = config('app.url');
        if (config('campaign.auth') !== true || config('app.debug')
            || config('database.connections.mysql.database') === 'restored'
            || strlen((string)config('campaign.signing')) < 32
            || !preg_match('/^[a-f0-9]{64}$/D', (string)config('campaign.encryption'))
            || (app()->environment('staging') && !str_starts_with($origin, 'https://'))) {
            Access::reject(503, 'not_configured', 'Test authentication is disabled.');
        }
        if (!$request->isMethodSafe() && (!$request->isJson() || $request->query->count() > 0
            || ($request->headers->has('Origin') && $request->header('Origin') !== $origin)
            || $request->header('Sec-Fetch-Site') === 'cross-site')) {
            Access::reject(403, 'invalid_origin', 'Use the campaign sign-in page.');
        }
        try {
            $this->schema->verify();
            DB::statement("SET SESSION time_zone = '+00:00'");
            DB::statement('SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED');
            if ((DB::table('delivery_mode')->where('id', 1)->value('mode') ?? 'test') !== 'test') {
                throw new \RuntimeException();
            }
        } catch (Throwable) {
            Access::reject(503, 'unavailable', 'Test database unavailable.');
        }
        $ranges = (string)config('campaign.proxies');
        if ($ranges === '' && app()->environment('staging')) {
            Log::warning('No trusted proxies configured. Forwarded addresses ignored.');
        }
        $ip = $this->addresses->resolve((string)$request->server('REMOTE_ADDR'), implode(',', $request->headers->all('x-forwarded-for')), $ranges);
        Log::withContext(['campaign_ip' => $ip]);
        $request->attributes->set('campaign_ip', $ip);
        $response = $next($request);
        $response->headers->set('Cache-Control', 'no-store');
        return $response;
    }
}
