import request from 'supertest';
import app from '../src/app';
import prisma from '../src/lib/prisma';
import { generateAccessToken } from '../src/utils/jwt';
import { v4 as uuidv4 } from 'uuid';

describe('Coin Purchases & Idempotency Tests (Section 8 & 16)', () => {
  let userToken: string;
  let userId: string;
  let packageId: string;

  beforeAll(async () => {
    const user = await prisma.user.findFirst({ where: { role: 'USER' } });
    userId = user!.id;
    userToken = generateAccessToken({ userId: user!.id, role: 'USER', email: user!.email });

    const pkg = await prisma.coinPackage.findFirst({ where: { is_active: true } });
    packageId = pkg!.id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  test('Verified coin purchase successfully credits user wallet and creates ledger record', async () => {
    const providerTransactionId = `google_play_order_${uuidv4()}`;

    // Get initial balance
    const walletBefore = await prisma.coinWallet.findUnique({ where: { user_id: userId } });
    const initialCoins = walletBefore?.available_coins || 0;

    const res = await request(app)
      .post('/api/wallet/purchase/verify')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        provider: 'GOOGLE_PLAY',
        package_id: packageId,
        provider_transaction_id: providerTransactionId,
        purchase_token: 'valid_mock_store_token_123',
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.is_duplicate).toBe(false);

    // Verify wallet updated in database
    const walletAfter = await prisma.coinWallet.findUnique({ where: { user_id: userId } });
    expect(walletAfter?.available_coins).toBe(initialCoins + res.body.purchase.coins_credited);

    // Verify ledger entry
    const ledger = await prisma.walletTransaction.findUnique({
      where: { idempotency_key: `purchase_${providerTransactionId}` },
    });
    expect(ledger).toBeDefined();
    expect(ledger?.transaction_type).toBe('PURCHASE');
  });

  test('Duplicate purchase event is handled idempotently without double-crediting', async () => {
    const duplicateTxId = `stripe_charge_${uuidv4()}`;

    // First request
    const res1 = await request(app)
      .post('/api/wallet/purchase/verify')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        provider: 'STRIPE',
        package_id: packageId,
        provider_transaction_id: duplicateTxId,
      });

    expect(res1.status).toBe(200);
    expect(res1.body.is_duplicate).toBe(false);

    const balanceAfterFirst = (await prisma.coinWallet.findUnique({ where: { user_id: userId } }))?.available_coins;

    // Second request with SAME transaction ID (replay attack or network retry)
    const res2 = await request(app)
      .post('/api/wallet/purchase/verify')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        provider: 'STRIPE',
        package_id: packageId,
        provider_transaction_id: duplicateTxId,
      });

    expect(res2.status).toBe(200);
    expect(res2.body.is_duplicate).toBe(true);

    const balanceAfterSecond = (await prisma.coinWallet.findUnique({ where: { user_id: userId } }))?.available_coins;

    // Balance must NOT have increased twice
    expect(balanceAfterSecond).toBe(balanceAfterFirst);
  });

  test('Authenticated user can add, list, set default, and remove saved payout accounts', async () => {
    const addRes = await request(app)
      .post('/api/wallet/payout-accounts')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        method: 'JAZZCASH',
        account_title: 'John Miller',
        account_number: '03001234567',
      });

    expect(addRes.status).toBe(201);
    expect(addRes.body.success).toBe(true);
    const accountId = addRes.body.data.id;

    const listRes = await request(app)
      .get('/api/wallet/payout-accounts')
      .set('Authorization', `Bearer ${userToken}`);
    expect(listRes.status).toBe(200);
    expect(Array.isArray(listRes.body.data)).toBe(true);
    expect(listRes.body.data.some((a: any) => a.id === accountId)).toBe(true);

    const defRes = await request(app)
      .put(`/api/wallet/payout-accounts/${accountId}/default`)
      .set('Authorization', `Bearer ${userToken}`);
    expect(defRes.status).toBe(200);
    expect(defRes.body.data.is_default).toBe(true);

    const delRes = await request(app)
      .delete(`/api/wallet/payout-accounts/${accountId}`)
      .set('Authorization', `Bearer ${userToken}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.success).toBe(true);
  });
});
