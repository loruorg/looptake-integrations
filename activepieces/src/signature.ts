import { createHmac, timingSafeEqual } from 'node:crypto';

const TOLERANCE_SECONDS = 300;

/** Checks the `Looptake-Signature` header (`t=<unix seconds>,v1=<hex>`) against the raw body. */
export function isSignatureValid(rawBody: string, header: string | undefined, secret: string): boolean {
  const [, time, received] = /^t=(\d{1,12}),v1=([\da-f]{64})$/.exec(header ?? '') ?? [];
  if (!time || !received || Math.abs(Date.now() / 1000 - Number(time)) > TOLERANCE_SECONDS) return false;
  const expected = createHmac('sha256', secret).update(`${time}.${rawBody}`).digest();
  return timingSafeEqual(Buffer.from(received, 'hex'), expected);
}
