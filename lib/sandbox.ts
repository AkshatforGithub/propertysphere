/**
 * Sandbox stand-ins for the payment provider, e-signature service and map links.
 * Every provider call goes through withTimeout so a hung provider surfaces as a clean error.
 * `simulate` lets the demo and tests force the failure paths.
 */
export type Simulate = "ok" | "fail" | "timeout";
export class ProviderError extends Error {
  constructor(public kind: "declined" | "timeout", message: string) { super(message); }
}

const PROVIDER_TIMEOUT_MS = 1500;

export async function withTimeout<T>(p: Promise<T>, ms = PROVIDER_TIMEOUT_MS): Promise<T> {
  let t: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, rej) => { t = setTimeout(() => rej(new ProviderError("timeout", "Payment provider timed out")), ms); });
  try { return await Promise.race([p, timeout]); } finally { clearTimeout(t); }
}

const ref = (prefix: string) => `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 10)}`;
const hang = () => new Promise<never>(() => {});

async function call<T>(simulate: Simulate | undefined, ok: () => T, declined: string, timeoutMs?: number): Promise<T> {
  return withTimeout((async () => {
    if (simulate === "timeout") return hang();
    if (simulate === "fail") throw new ProviderError("declined", declined);
    return ok();
  })(), timeoutMs);
}

/** Card charge. The idempotency key is what a real provider would dedupe on. */
export const charge = (amountCents: number, idempotencyKey: string, simulate?: Simulate, timeoutMs?: number) =>
  call(simulate, () => ({ providerRef: ref("sbx_pay"), amountCents, idempotencyKey }), "Card declined by the sandbox", timeoutMs);

/** Deposit refund to the tenant's account. */
export const payout = (amountCents: number, idempotencyKey: string, simulate?: Simulate) =>
  call(simulate, () => ({ providerRef: ref("sbx_po"), amountCents, idempotencyKey }), "Refund rejected by the sandbox bank");

/** E-signature sandbox: returns an envelope reference. Test signatures are never legally binding. */
export const esign = (leaseId: string, signer: string, simulate?: Simulate) =>
  call(simulate, () => ({ envelopeRef: ref("sbx_sig"), leaseId, signer, binding: false as const, note: "Sandbox test signature, not legally binding" }), "Signature envelope was voided");

export const mapLink = (lat: number, lng: number) =>
  `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=16/${lat}/${lng}`;
