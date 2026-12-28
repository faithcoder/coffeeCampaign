import type { Request } from 'express';

export const demoEmail = 'admin@example.test';

// Never infer a local peer from proxy headers. Check each session use as well as login.
export function localAdminAllowed(req: Request, env: NodeJS.ProcessEnv = process.env) {
  const port = String(req.socket.localPort);
  const host = `127.0.0.1:${port}`;
  const origin = `http://${host}`;
  return (
    env.LOCAL_DEMO_ADMIN === 'true' &&
    env.APP_MODE === 'test' &&
    (!env.NODE_ENV || env.NODE_ENV === 'development' || env.NODE_ENV === 'test') &&
    env.HOST === '127.0.0.1' &&
    env.PORT === port &&
    env.APP_URL === origin &&
    !env.TRUSTED_PROXY_CIDRS &&
    req.socket.remoteAddress === '127.0.0.1' &&
    req.socket.localAddress === '127.0.0.1' &&
    req.get('host') === host &&
    (!req.get('origin') || req.get('origin') === origin) &&
    !Object.keys(req.headers).some(
      (key) =>
        key === 'forwarded' ||
        key.startsWith('x-forwarded-') ||
        key.startsWith('cf-') ||
        key === 'x-real-ip' ||
        key === 'via',
    ) &&
    (!req.get('sec-fetch-site') || ['same-origin', 'none'].includes(req.get('sec-fetch-site') ?? '')) &&
    (req.method !== 'POST' || req.get('origin') === origin)
  );
}

// Explicit Test-only exception for the seeded staff account. Never grants a session by itself.
export function testAdminOtpOnly(email: string, env: NodeJS.ProcessEnv = process.env) {
  return env.APP_MODE === 'test' && env.TEST_ADMIN_MFA_REQUIRED === 'false' && email === demoEmail;
}
