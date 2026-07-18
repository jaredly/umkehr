import type {ServerConfig} from './config';

export function isTrustedOrigin(request: Request, config: ServerConfig) {
    const origin = request.headers.get('origin');
    if (!origin) return false;
    return origin === new URL(config.baseUrl).origin || config.trustedOrigins.includes(origin);
}

export function corsHeaders(request: Request, config: ServerConfig): Record<string, string> {
    const origin = request.headers.get('origin');
    if (!origin || !isTrustedOrigin(request, config)) return {};
    return {
        'access-control-allow-origin': origin,
        'access-control-allow-credentials': 'true',
        'access-control-allow-headers': 'content-type',
        'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
        vary: 'Origin',
    };
}

export function withCors(response: Response, request: Request, config: ServerConfig) {
    const headers = new Headers(response.headers);
    for (const [name, value] of Object.entries(corsHeaders(request, config))) headers.set(name, value);
    return new Response(response.body, {status: response.status, statusText: response.statusText, headers});
}
