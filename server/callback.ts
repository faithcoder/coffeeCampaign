import type { Database } from './sql.js';
import { rows } from './sql.js';
import { verifyInvoice } from './domain/signature.js';

// Build the HTTP envelope without opening a socket. Only the Test receiver consumes it.
export function callbackRequest(payload: Record<string, unknown>) {
  const { event, invoiceNumber, validatedCode, voucher, redemption } = payload;
  return new Request('https://upmind.example.test/redemptions', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'HostingCoffeeCampaign/1.0' },
    body: JSON.stringify({ event, invoiceNumber, validatedCode, voucher, redemption }),
  });
}

export async function receiveCallback(db: Database, request: Request) {
  const payload = await request.json();
  if (payload.event !== 'voucher.redeemed') return 204;
  const [invoice] = await rows(db, 'SELECT signed_email FROM invoice_requests WHERE invoice_number=?', [
    payload.invoiceNumber,
  ]);
  if (
    !invoice ||
    !verifyInvoice(
      payload.invoiceNumber,
      invoice.signed_email,
      payload.validatedCode,
      process.env.TEST_SIGNING_SECRET!,
    )
  )
    return 401;
  if (!payload.redemption?.reference) return 400;
  await db.execute(
    'INSERT INTO fake_upmind_events (reference,payload) VALUES (?,?) ON DUPLICATE KEY UPDATE reference=reference',
    [payload.redemption.reference, JSON.stringify(payload)],
  );
  return 200;
}
