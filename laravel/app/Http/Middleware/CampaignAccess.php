<?php

declare(strict_types=1);

namespace App\Http\Middleware;

use App\Services\Auth\Access;
use App\Services\Auth\Sessions;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

final class CampaignAccess
{
    public function __construct(private Sessions $sessions)
    {
    }

    public function handle(Request $request, Closure $next, string $scope): Response
    {
        if (config('campaign.management') !== true) {
            Access::reject(503, 'not_configured', 'Campaign management is disabled.');
        }
        $actor = $this->sessions->current($request);
        if ($scope !== 'own' && $actor->role !== 'admin') {
            Access::reject(403, 'forbidden', 'Administrator access required.');
        }
        if ($scope === 'issue') {
            if (!$actor->recent) {
                Access::reject(403, 'reauthenticate', 'Sign in again before changing vouchers.');
            }
            Access::limit('voucher-admin:'.$actor->id, 60, 3600);
        }
        $request->setUserResolver(fn () => $actor);
        return $next($request);
    }
}
