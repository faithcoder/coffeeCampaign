import { allowed, provider } from './transports.js';
import { HttpError } from './sql.js';
import { randomUUID } from 'node:crypto';
import type { Pool } from 'mysql2/promise';
import { transaction, rows, type Database } from './sql.js';
import { readConfig } from './config.js';
import { callbackRequest, receiveCallback } from './callback.js';
export async function deliveryMode(db: Database, lock = false) {
  const [state] = await rows(
    db,
    `SELECT mode,revision FROM delivery_mode WHERE id=1${lock ? ' LOCK IN SHARE MODE' : ''}`,
  );
  return state ?? { mode: 'test', revision: 0 };
}
export async function enqueue(
  db: Database,
  key: string,
  kind: 'email' | 'sms' | 'upmind',
  payload: { to?: string; [key: string]: unknown },
) {
  if (kind !== 'upmind' && payload.to && !key.startsWith('preview:') && allowed(kind, payload.to)) {
    const state = await deliveryMode(db, true);
    if (state.mode === 'live')
      payload = {
        ...payload,
        modeRevision: state.revision,
        transport: kind === 'email' ? 'SMTP' : 'BulkSMSBD',
      };
  }
  await db.execute(
    'INSERT IGNORE INTO delivery_outbox (id,delivery_key,kind,payload,next_run,queued_at) VALUES (?,?,?,?,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))',
    [randomUUID(), key, kind, JSON.stringify(payload)],
  );
  return !!payload.transport;
}
export const retryDelays = [60, 300, 1800, 7200, 21600, 43200, 86400];
async function finish(
  db: Database,
  job: import('./sql.js').SqlRow,
  now: Date,
  status: number | null,
  reason?: string,
  stop = false,
) {
  const ok = status !== null && status >= 200 && status < 300;
  const delay = retryDelays[job.attempts - 1];
  const state = ok ? 'delivered' : delay && !stop ? 'pending' : 'failed';
  const retry = state === 'pending' ? new Date(now.getTime() + delay * 1000) : null;
  const error = ok
    ? null
    : reason
      ? reason
      : status === null
        ? 'Worker lease expired'
        : `Simulated receiver HTTP ${status}`;
  await db.execute(
    'UPDATE delivery_attempts SET finished_at=?,outcome=?,http_status=?,retry_at=? WHERE token=?',
    [
      now,
      status === null ? 'expired' : state === 'pending' ? 'retry' : state,
      status,
      retry,
      job.lease_token,
    ],
  );
  await db.execute(
    'UPDATE delivery_outbox SET state=?,next_run=?,last_error=?,lease_token=NULL,lease_until=NULL WHERE id=?',
    [state, retry ?? now, error, job.id],
  );
}

// Commit ownership before delivery. An interrupted attempt consumes one retry.
export async function claimDelivery(pool: Pool, now: Date) {
  readConfig();
  return transaction(
    pool,
    async (db) => {
      const [job] = await rows(
        db,
        `SELECT id,state,attempts,lease_token FROM delivery_outbox
   WHERE (state='pending' AND next_run<=?) OR (state='leased' AND lease_until<=?)
   ORDER BY next_run,id LIMIT 1 FOR UPDATE SKIP LOCKED`,
        [now, now],
      );
      if (!job) return null;
      if (job.state === 'leased') {
        await finish(db, job, now, null);
        return { id: job.id, token: null };
      }
      const token = randomUUID();
      await db.execute(
        "UPDATE delivery_outbox SET state='leased',attempts=attempts+1,lease_token=?,lease_until=? WHERE id=?",
        [token, new Date(now.getTime() + 30000), job.id],
      );
      await db.execute(
        'INSERT INTO delivery_attempts (token,job_id,attempt_no,started_at) VALUES (?,?,?,?)',
        [token, job.id, job.attempts + 1, now],
      );
      return { id: job.id, token };
      // Avoid next-key locks when competing workers update the state index.
    },
    'read committed',
  );
}

async function receiveLocally(db: Database, job: import('./sql.js').SqlRow) {
  const { payload, attempts } = job;
  if (payload.testFailures && attempts <= payload.testFailures) return 500;
  if (job.kind !== 'upmind') {
    await db.execute('INSERT IGNORE INTO message_inbox (delivery_key,kind,payload) VALUES (?,?,?)', [
      job.delivery_key,
      job.kind,
      JSON.stringify(payload),
    ]);
    return 200;
  }
  const request = callbackRequest(payload);
  const status = await receiveCallback(db, request);
  if (request.signal.aborted || (status === 200 && payload.testTimeoutAfterStore && attempts === 1))
    return 504;
  return status;
}

export async function runTestWorker(pool: Pool, clock?: Date) {
  let processed = 0;
  while (processed < 50) {
    const claim = await claimDelivery(pool, clock ?? new Date());
    if (!claim) break;
    processed++;
    if (!claim.token) continue;
    await transaction(pool, async (db) => {
      const now = clock ?? new Date();
      const [job] = await rows(
        db,
        "SELECT * FROM delivery_outbox WHERE id=? AND state='leased' AND lease_token=? AND lease_until>? FOR UPDATE",
        [claim.id, claim.token, now],
      );
      if (!job) return;
      if (job.kind === 'upmind' || !job.payload.transport)
        return finish(db, job, now, await receiveLocally(db, job));
      const state = await deliveryMode(db, true);
      if (state.mode !== 'live' || state.revision !== job.payload.modeRevision)
        return finish(db, job, now, 409, 'Delivery mode changed. Message suppressed.', true);
      const [prefix, id] = job.delivery_key.split(':');
      const table =
        prefix === 'otp'
          ? 'otp_challenges'
          : prefix === 'bind'
            ? 'phone_challenges'
            : prefix === 'outlet-phone'
              ? 'outlet_phone_challenges'
              : null;
      if (
        table &&
        !(
          await rows(
            db,
            `SELECT id FROM ${table} WHERE id=? AND consumed_at IS NULL AND expires_at>UTC_TIMESTAMP(3)`,
            [id],
          )
        ).length
      )
        return finish(db, job, now, 410, 'Code expired or already used. Request another code.', true);
      if (
        job.payload.template === 'partner_invitation' &&
        !(
          await rows(
            db,
            "SELECT id FROM partner_invitations WHERE id=? AND state='pending' AND expires_at>UTC_TIMESTAMP(3)",
            [id],
          )
        ).length
      )
        return finish(db, job, now, 410, 'Invitation no longer active.', true);
      try {
        await provider(db, job.kind, job.payload);
      } catch (e) {
        return finish(
          db,
          job,
          now,
          503,
          e instanceof HttpError ? e.message : 'Provider unavailable',
          !!table && job.attempts >= 2,
        );
      }
      await finish(db, job, now, 202);
    });
  }
  return processed;
}
