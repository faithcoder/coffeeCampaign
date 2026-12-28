export function parseMoney(value: string): number {
  if (!/^(0|[1-9]\d{0,8})(\.\d{1,2})?$/.test(value))
    throw new Error('Enter a positive amount with at most two decimal places.');
  const [whole, fraction = ''] = value.split('.');
  const result = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (result <= 0) throw new Error('Amount must be positive.');
  return result;
}
export function settle(bill: number, face: number, bps: number | null = null) {
  if (![bill, face].every((n) => Number.isSafeInteger(n) && n > 0))
    throw new Error('Amounts must be positive integer poisha.');
  if (bps !== null && (!Number.isInteger(bps) || bps < 1 || bps > 10000))
    throw new Error('Invalid percentage.');
  const discount = bps === null ? bill : Number((BigInt(bill) * BigInt(bps)) / 10000n);
  const covered = Math.min(discount, face);
  return {
    bill,
    faceConsumed: face,
    partnerPayable: covered,
    customerPays: bill - covered,
    forfeited: face - covered,
  };
}
export function eligible(
  amountMinor: bigint,
  currency: 'USD' | 'BDT',
  paid: boolean,
  bdtPerUsd?: { numerator: bigint; denominator: bigint },
): boolean {
  if (!paid || amountMinor <= 0n) return false;
  if (currency === 'USD') return amountMinor > 1500n;
  if (!bdtPerUsd || bdtPerUsd.numerator <= 0n || bdtPerUsd.denominator <= 0n) return false;
  return amountMinor * bdtPerUsd.denominator > 1500n * bdtPerUsd.numerator;
}
