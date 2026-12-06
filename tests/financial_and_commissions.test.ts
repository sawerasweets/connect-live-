import {
  toCents,
  fromCents,
  calculateCommissionSplit,
  calculateCallCharge,
  computeWebhookSignature,
  verifyWebhookSignature,
} from '../src/utils/financial';

describe('Financial Arithmetic & Commission Rules (Section 9 & 16)', () => {
  test('Exact decimal arithmetic converts between major units and integer cents without rounding leaks', () => {
    expect(toCents(10.55)).toBe(1055);
    expect(toCents(0.01)).toBe(1);
    expect(fromCents(1055)).toBe(10.55);
    expect(fromCents(1)).toBe(0.01);
  });

  test('Commission calculations ensure: grossAmount === commissionAmount + creatorAmount', () => {
    // 20% platform commission on PKR 1,000
    const split1 = calculateCommissionSplit(1000.0, 20.0);
    expect(split1.grossAmount).toBe(1000.0);
    expect(split1.commissionAmount).toBe(200.0);
    expect(split1.creatorAmount).toBe(800.0);
    expect(split1.grossAmount).toBe(split1.commissionAmount + split1.creatorAmount);

    // Odd cent split (e.g. 15.37 at 20%)
    const split2 = calculateCommissionSplit(15.37, 20.0);
    expect(Number((split2.commissionAmount + split2.creatorAmount).toFixed(2))).toBe(15.37);
  });

  test('Call charge calculates 1-minute minimum and ceil for fractional minutes', () => {
    // 0 seconds -> 0 charge
    expect(calculateCallCharge(0, 60).coinCharge).toBe(0);

    // 15 seconds paid -> 1 billed minute (60 coins)
    expect(calculateCallCharge(15, 60).billedMinutes).toBe(1);
    expect(calculateCallCharge(15, 60).coinCharge).toBe(60);

    // 61 seconds -> 2 billed minutes (120 coins)
    expect(calculateCallCharge(61, 60).billedMinutes).toBe(2);
    expect(calculateCallCharge(61, 60).coinCharge).toBe(120);

    // 120 seconds -> 2 billed minutes (120 coins)
    expect(calculateCallCharge(120, 60).billedMinutes).toBe(2);
    expect(calculateCallCharge(120, 60).coinCharge).toBe(120);
  });

  test('Webhook signature verification verifies authentic HMAC payloads and rejects tampered payloads', () => {
    const payload = JSON.stringify({ event: 'charge.successful', amount: 1000 });
    const secret = 'super_secret_webhook_test_key';

    const validSignature = computeWebhookSignature(payload, secret);
    expect(verifyWebhookSignature(payload, validSignature, secret)).toBe(true);

    // Tampered payload
    const tamperedPayload = JSON.stringify({ event: 'charge.successful', amount: 99999 });
    expect(verifyWebhookSignature(tamperedPayload, validSignature, secret)).toBe(false);

    // Invalid signature
    expect(verifyWebhookSignature(payload, 'deadbeef12345678', secret)).toBe(false);
  });
});
