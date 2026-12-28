<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

final class FrontendController
{
    private const TYPES = ['js' => 'text/javascript', 'css' => 'text/css', 'woff2' => 'font/woff2'];

    public function dashboard(Request $request): Response
    {
        $query = $request->getQueryString();
        return response('', 302, [
            'Location' => '/'.($query ? '?'.$query : ''),
            'Cache-Control' => 'private, no-store',
        ]);
    }

    public function page(): Response
    {
        $file = base_path('../dist/web/index.html');
        abort_unless(is_file($file) && !is_link($file), 503);
        $nonce = base64_encode(random_bytes(24));
        // Authorize only the compiled Vite entry point, never arbitrary inline markup.
        $html = preg_replace(
            '~<script type="module" crossorigin src="(/assets/index-[a-zA-Z0-9_-]+[.]js)"></script>~',
            '<script nonce="'.$nonce.'" type="module" crossorigin src="$1"></script>',
            file_get_contents($file),
            1,
            $count
        );
        abort_unless($count === 1, 503);
        return response($html, 200, [
            'Content-Type' => 'text/html; charset=utf-8',
            'Cache-Control' => 'private, no-store',
            'Referrer-Policy' => 'no-referrer',
            'X-Content-Type-Options' => 'nosniff',
            'X-Frame-Options' => 'DENY',
            'X-Robots-Tag' => 'noindex, nofollow',
            'Permissions-Policy' => 'camera=(self), geolocation=(self), microphone=()',
            'Content-Security-Policy' => "default-src 'self'; script-src 'nonce-{$nonce}' 'strict-dynamic'; script-src-attr 'none'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; "
                ."form-action 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:",
        ]);
    }

    public function asset(string $file): BinaryFileResponse
    {
        $path = base_path('../dist/web/assets/'.$file);
        abort_unless(is_file($path) && !is_link($path), 404);
        return response()->file($path, [
            'Content-Type' => self::TYPES[pathinfo($file, PATHINFO_EXTENSION)],
            'Cache-Control' => 'public, max-age=31536000, immutable',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }
}
