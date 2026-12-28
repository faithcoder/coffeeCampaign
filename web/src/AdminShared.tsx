export type OutletSummary = { id: string; active: number; name: string; partner_name: string };
export type BranchRecord = OutletSummary & {
  address: string;
  partner_id: string;
  phone: string;
  phone_verified: number;
  pin_configured: number;
  manages_business: number;
  revision: number;
  code: string;
};
export type RedemptionResult = {
  id: string;
  reference: string;
  pos_code: string;
  bill_poisha: number;
  discount_poisha: number;
  due_poisha: number;
  forfeited_poisha: number;
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- Shared JSON transport serves distinct routes. Consumers type their response state.
export type Api = (path: string, body?: unknown) => Promise<any>;
export const initials = (s: string) =>
  s
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((x) => x[0])
    .join('')
    .toUpperCase();
export const money = (n: number) =>
  `৳${(Number(n) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
export const date = (d: string, time = false) =>
  d
    ? new Date(d).toLocaleString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        ...(time ? { hour: '2-digit', minute: '2-digit' } : {}),
        timeZone: 'Asia/Dhaka',
      })
    : '—';
export const clean = (s: string) => s.replace(/[._]/g, ' ').replace(/^./, (c) => c.toUpperCase());
export function Status({ value }: { value: string }) {
  return <span className={`state ${value}`}>{clean(value === 'submitted' ? 'In review' : value)}</span>;
}
