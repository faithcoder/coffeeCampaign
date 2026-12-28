<?php

declare(strict_types=1);

use App\Http\Controllers\FrontendController;
use Illuminate\Support\Facades\Route;

// Avoid Laravel web sessions. The campaign API owns the session and CSRF lifecycle.
Route::get('/dashboard', [FrontendController::class, 'dashboard']);
foreach (['/', '/staff', '/superass', '/partner', '/r/{code}', '/invite/{token}'] as $path) {
    Route::get($path, [FrontendController::class, 'page']);
}
Route::get('/assets/{file}', [FrontendController::class, 'asset'])
    ->where('file', '[A-Za-z0-9_-]+\.(js|css|woff2)');
