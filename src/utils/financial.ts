import crypto from 'crypto';

/**
 * Exact decimal financial settlement helper
 * Uses integer cents (100 = 1.00) to prevent floating-point inaccuracies
 */
export function toCents(amount: number): number {
  return Math.round(Number((amount * 100).toFixed(4)));
}

export function fromCents(cents: number): number {
  return Number((cents / 100).toFixed(2));
}

export interface SplitResult {
  grossAmount: number;
  commissionAmount: number;
  creatorAmount: number;
}

/**
 * Calculates commission and creator earnings using scaled integer math.
 * Ensures: grossAmount === commissionAmount + creatorAmount
 */
export function calculateCommissionSplit(
  grossAmount: number,
  commissionPercent: number
): SplitResult {
  const grossCents = toCents(grossAmount);
  const commissionCents = Math.round(grossCents * (commissionPercent / 100));
  const creatorCents = grossCents - commissionCents;

  return {
    grossAmount: fromCents(grossCents),
    commissionAmount: fromCents(commissionCents),
    creatorAmount: fromCents(creatorCents),
  };
}

/**
 * Calculates call coin charge based on verified duration and rate per minute.
 * Policy: 1-minute minimum, ceil to nearest minute for fractional minutes.
 */
export function calculateCallCharge(
  durationSeconds: number,
  coinsPerMinute: number
): { billedMinutes: number; coinCharge: number } {
  if (durationSeconds <= 0) {
    return { billedMinutes: 0, coinCharge: 0 };
  }
  const billedMinutes = Math.max(1, Math.ceil(durationSeconds / 60));
  const coinCharge = billedMinutes * coinsPerMinute;
  return { billedMinutes, coinCharge };
}

/**
 * Computes HMAC-SHA256 signature for webhook verification
 */
export function computeWebhookSignature(payload: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

/**
 * Constant-time comparison to prevent timing attacks
 */
export function verifyWebhookSignature(
  payload: string,
  signature: string,
  secret: string
): boolean {
  try {
    const expected = computeWebhookSignature(payload, secret);
    return crypto.timingSafeEqual(Buffer.from(signature, 'hex'), Buffer.from(expected, 'hex'));
  } catch {
    return false;
  }
}
