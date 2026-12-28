import { readiness } from './readiness.js';
import express from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import path from 'node:path';
import type { Pool } from 'mysql2/promise';
import { ZodError } from 'zod';
import { authRouter } from './auth.js';
import { privateApi } from './api.js';
import { HttpError } from './sql.js';
import { audit, clientIp, limit } from './security.js';
import { issue } from './issuance.js';
export function createApp(pool?: Pool) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', false);
  app.use(helmet());
  app.use(cookieParser());
  app.use(express.json({ limit: '32kb' }));
  app.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.locals.ip = clientIp(
      req.socket.remoteAddress ?? '',
      req.get('X-Forwarded-For'),
      (process.env.TRUSTED_PROXY_CIDRS ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    );
    next();
  });
  app.get('/api/health', (_req, res) =>
    res.json({ status: 'ok', mode: 'test', milestone: 'development', liveEnabled: false }),
  );
  if (pool) {
    const ready = readiness(pool);
    app.get('/api/ready', async (_req, res) => {
      if (!(await ready())) {
        res.status(503).json({ status: 'unavailable' });
        return;
      }
      res.json({ status: 'ready' });
    });
    app.post('/api/integrations/upmind/vouchers', async (req, res) => {
      const started = Date.now();
      res.once('finish', () => {
        const status = res.statusCode;
        const result =
          (
            {
              201: 'issued',
              202: 'pending_review',
              200: 'processed',
              401: 'signature_rejected',
              429: 'rate_limited',
            } as Record<number, string>
          )[status] ?? 'error';
        void audit(pool, null, 'upmind.request', 'issuance', {
          status,
          result,
          elapsedMs: Date.now() - started,
        }).catch(() => console.warn('Could not record issuance audit.'));
      });
      if (!req.is('application/json'))
        throw new HttpError(400, 'invalid_request', 'JSON content type is required.');
      await limit(pool, `integration:${res.locals.ip}`, 60, 60);
      const result = await issue(pool, req.body);
      res.status(result.code).json(result.body);
    });
    app.use('/api/auth', authRouter(pool));
    app.use('/api', privateApi(pool));
  }
  app.use('/api', (_req, res) =>
    res
      .status(503)
      .json({ status: 'error', error: 'not_configured', message: 'This capability is not enabled yet.' }),
  );
  app.use(express.static(path.resolve('dist/web')));
  app.get(['/dashboard', '/staff', '/superass', '/partner', '/r/:code', '/invite/:token'], (_req, res) =>
    res.sendFile(path.resolve('dist/web/index.html')),
  );
  app.use(
    (
      error: Error & { type?: string; code?: string },
      req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      if (
        !(error instanceof HttpError) &&
        !(error instanceof ZodError) &&
        (req.path.startsWith('/api/admin/campaigns') ||
          req.path.startsWith('/api/admin/partner-outlets') ||
          req.path.startsWith('/api/admin/delivery-settings') ||
          req.path === '/api/auth/password') &&
        !error.type
      ) {
        const code = String(error.code ?? '');
        const reason = /^(ER_[A-Z_]+|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|ECONNRESET)$/.test(code)
          ? code
          : 'UNKNOWN';
        console.error('Campaign settings or login request failed', reason);
        const migration = ['ER_NO_SUCH_TABLE', 'ER_BAD_FIELD_ERROR'].includes(reason);
        res.status(503).json({
          error: migration ? 'schema_missing' : 'configuration_failed',
          message: migration
            ? 'Database schema incomplete. Run npm run migrate against the worker database, then retry.'
            : `Could not access campaign settings (${reason}). Check /api/ready and the worker database configuration.`,
        });
        return;
      }
      const status =
        error instanceof HttpError
          ? error.status
          : error instanceof ZodError
            ? 422
            : error.type === 'entity.parse.failed'
              ? 400
              : error.code === 'LIMIT_FILE_SIZE'
                ? 413
                : 503;
      if (status === 429) res.setHeader('Retry-After', '60');
      const fields =
        error instanceof HttpError
          ? error.fields
          : error instanceof ZodError
            ? [...new Set(error.issues.map((issue) => issue.path.join('.')))]
            : undefined;
      res.status(status).json({
        status: 'error',
        ...(fields ? { fields } : {}),
        error:
          error instanceof HttpError
            ? error.code
            : status === 422
              ? 'invalid_fields'
              : status === 400
                ? 'invalid_request'
                : 'temporarily_unavailable',
        message:
          error instanceof HttpError
            ? error.message
            : status === 503
              ? 'Service temporarily unavailable. Please retry.'
              : 'Check the submitted fields.',
      });
    },
  );
  return app;
}
