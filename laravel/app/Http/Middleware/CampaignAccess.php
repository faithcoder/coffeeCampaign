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

    public function handle(Request $request, Closure $next, string $scope, string $feature = 'management'): Response
    {
        if (config('campaign.'.$feature) !== true) {
            Access::reject(503, 'not_configured', 'This Test feature is disabled.');
        }
        $actor = $this->sessions->current($request);
        $allowed = match ($scope) {
            'own' => ['admin', 'partner', 'customer'],
            'admin', 'issue', 'staff' => ['admin'],
            'branch' => ['admin', 'partner'],
            'partner' => ['partner'],
            'customer' => ['customer'],
            'counter' => ['customer', 'partner'],
            default => [],
        };
        if (!in_array($actor->role, $allowed, true)) {
            Access::reject(403, 'forbidden', 'Access denied.');
        }
        if ($scope === 'staff') {
            if (!$actor->staffAccess) {
                Access::reject(403, 'staff_only', 'Sign in with your administrator password.');
            }
            if (!$request->isMethodSafe()) {
                if (!$actor->recent) {
                    Access::reject(403, 'expired', 'Sign in again before managing users.');
                }
                Access::limit('staff-management:'.$actor->id, 30, 3600);
            }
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
