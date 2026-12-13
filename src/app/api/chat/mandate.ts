export type Limits = { account: string; per_task: string; used: string; currency: string };

export const fixtureRequest = /^(?:please\s+)?pay (?:my |the )?bayview power bill \(fixture\)[.!]?$/i;

export function paymentApproval(limits: Limits, mandate: { currency: string; transactionCapMinor: number; facts: { amount: string } }) {
  const remaining = Math.max(0, Number(limits.account) - Number(limits.used));
  const cap = Math.min(remaining, Number(limits.per_task), mandate.transactionCapMinor);
  const amount = Math.round(Number(mandate.facts.amount) * 100);
  return {
    cap,
    remaining,
    blocked: !Number.isSafeInteger(cap) || !Number.isSafeInteger(amount) || amount <= 0 || amount > cap || limits.currency !== mandate.currency,
  };
}

export function amountMinor(value: string) {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  const minor = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(minor) ? minor : null;
}
