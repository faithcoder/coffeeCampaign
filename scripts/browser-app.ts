import express from 'express';
import { request } from 'node:http';
import type { Pool } from 'mysql2/promise';
import { createApp } from '../server/app.js';

// Test-only loopback adapter. Forward the complete browser request to PHP.
export function browserApp(db: Pool) {

  const port = Number(process.env.DRILL_AUTH_PORT);
  if (!port) return createApp(db);
  if (!process.env.TEST_DATABASE_SOCKET?.startsWith('/tmp/coffee-drill-'))
    throw new Error('Disposable DB required');
  const app = express();
  app.use((req, res) => {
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

  return app;
}
