<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;

class LocalOnly
{
    public function handle(Request $request, Closure $next)
    {
        abort_unless(in_array($request->ip(), ['127.0.0.1', '::1'], true)
            && in_array($request->getHost(), ['localhost', '127.0.0.1', '[::1]'], true), 403,
            'Questa applicazione è disponibile solo sul computer locale.');

        $response = $next($request);
        $response->headers->set('Cache-Control', 'no-store, private');
        $response->headers->set('X-Content-Type-Options', 'nosniff');
        $response->headers->set('X-Frame-Options', $request->is('documents/*/preview') ? 'SAMEORIGIN' : 'DENY');
        $response->headers->set('Referrer-Policy', 'same-origin');

        return $response;
    }
}
