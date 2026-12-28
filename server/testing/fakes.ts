import { signInvoice, verifyInvoice } from '../domain/signature.js';
// Deliberately in-process: these doubles cannot make network calls or send messages.
export function fakeUpmind(secret: string) {
  const events = new Map<string, unknown>();
  return {
    request: (invoiceNumber: string, email: string) => ({
      invoiceNumber,
      email,
      phone: '01700000000',
      customerName: 'Fictional Customer',
      validatedCode: signInvoice(invoiceNumber, email, secret),
    }),
    receive: (
      event: {
        event: string;
        invoiceNumber: string;
        validatedCode: string;
        redemption: { reference: string };
      },
      storedEmail: string,
    ) => {
      if (!verifyInvoice(event.invoiceNumber, storedEmail, event.validatedCode, secret)) return 401;
      if (event.event === 'voucher.redeemed') events.set(event.redemption.reference, structuredClone(event));
      return 200;
    },
    count: () => events.size,
  };
}
export function localInbox() {
  const messages = new Map<string, { destination: string; body: string }>();
  return {
    send: (key: string, destination: string, body: string) => {
      if (!messages.has(key)) messages.set(key, { destination, body });
    },
    list: () => structuredClone([...messages.values()]),
  };
}
