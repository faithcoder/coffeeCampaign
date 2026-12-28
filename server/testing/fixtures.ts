import type { Clock } from './clock.js';
export function fixtures(clock: Clock) {
  const expiresAt = new Date(clock.now().getTime() + 30 * 86400000).toISOString();
  return [
    {
      kind: 'customer',
      id: 'customer-demo',
      payload: { name: 'Ayesha Demo', email: 'ayesha@example.test', phone: null },
    },
    {
      kind: 'admin',
      id: 'admin-demo',
      payload: { name: 'Demo Administrator', email: 'admin@example.test', loginEnabled: false },
    },
    ...['Garden Coffee', 'River Kitchen'].map((name, i) => ({
      kind: 'partner',
      id: `partner-${i + 1}`,
      payload: { name },
    })),
    ...[1, 2].flatMap((partner) =>
      ['Dhanmondi', 'Banani'].map((area, index) => ({
        kind: 'outlet',
        id: `outlet-${partner}-${index + 1}`,
        payload: {
          partnerId: `partner-${partner}`,
          name: area,
          address: `Fictional ${area} branch`,
          smsVerified: false,
        },
      })),
    ),
    ...[1, 2].map((i) => ({
      kind: 'voucher',
      id: `voucher-${i}`,
      payload: {
        customerId: 'customer-demo',
        invoiceNumber: `DEMO-10${i}`,
        facePoisha: 50000,
        expiresAt,
        status: 'available',
        terms: 'Single use. Unused balance is forfeited.',
        fictional: true,
      },
    })),
    {
      kind: 'invoice_request',
      id: 'request-pending',
      payload: {
        invoiceNumber: 'DEMO-103',
        email: 'pending@example.test',
        status: 'pending_review',
        reason: 'no_auto_campaign',
      },
    },
  ];
}
