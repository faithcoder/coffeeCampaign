import { createHmac, timingSafeEqual } from 'node:crypto';
export function signInvoice(invoiceNumber: string, email: string, secret: string) {
  if (secret.length < 32 || /[\s"']/.test(secret))
    throw new Error('Signing secret must be at least 32 characters without spaces or quotes.');
  return createHmac('sha256', secret).update(`${invoiceNumber}:${email}`, 'utf8').digest('hex');
}
export function verifyInvoice(invoiceNumber: string, email: string, digest: string, secret: string) {
  return (
    /^[a-f0-9]{64}$/.test(digest) &&
    timingSafeEqual(Buffer.from(digest, 'hex'), Buffer.from(signInvoice(invoiceNumber, email, secret), 'hex'))
  );
}
