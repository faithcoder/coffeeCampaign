import express from 'express';
import { request } from 'node:http';
import type { Pool } from 'mysql2/promise';
import { createApp } from '../server/app.js';

// Test-only loopback adapter. Only migrated routes go to Laravel.
export function browserApp(db: Pool) {
  const node = createApp(db);
  const port = Number(process.env.DRILL_AUTH_PORT);
  if (!port) return node;
  if (!process.env.TEST_DATABASE_SOCKET?.startsWith('/tmp/coffee-drill-'))
    throw new Error('Disposable DB required');
  const app = express();
  app.use((req, res, next) => {
    const migrated =
      /^\/api\/(?:auth\/|contacts(?:\/|$)|me$|logout$|vouchers(?:\/|$)|admin\/(?:campaigns(?:\/|$)|list\/(?:campaigns|requests|vouchers)$|issue-options$|integrations$|requests\/[^/]+\/decision$|customers(?:\/check-invoice)?$|vouchers(?:\/|$)))/;
    const branches =
      /^\/api\/(?:managed-outlets(?:\/|$)|outlets$|business\/|intents(?:\/|$)|partner\/pending$|redemptions$|admin\/(?:list\/partners$|partners(?:\/|$)|partner-(?:options|outlets|invitations|memberships)(?:\/|$)))/.test(
        req.path,
      );
    const finance =
      /^\/api\/(?:history(?:\/|$)|receipts\/|redemptions\/[^/]+\/(?:receipt-status|receipts)$|admin\/(?:list\/(?:receipts|payouts)$|reports$|receipts\/|payout-eligible$|payouts(?:\/|$)|redemptions\/[^/]+\/adjustments$))/.test(
        req.path,
      );
    const delivery =
      /^\/api\/admin\/(?:list\/deliveries$|inbox$|(?:delivery-settings|deliveries|templates)(?:\/|$))/.test(
        req.path,
      );
    if (!delivery && !finance && !branches && !migrated.test(req.path)) return next();
    const headers = { ...req.headers };
    if (headers.origin === `http://${headers.host}`) headers.origin = process.env.APP_URL;
    const upstream = request(
      { host: '127.0.0.1', port, path: req.originalUrl, method: req.method, headers },
      (response) => {
        res.writeHead(response.statusCode ?? 502, response.headers);
        response.pipe(res);
      },
    );
    upstream.on('error', () => res.sendStatus(502));
    req.pipe(upstream);
  });
  app.use(node);
  return app;
}
