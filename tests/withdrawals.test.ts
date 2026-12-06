import request from 'supertest';
import app from '../src/app';
import prisma from '../src/lib/prisma';
import { generateAccessToken } from '../src/utils/jwt';

describe('Creator Earnings & Withdrawal Lifecycle Tests (Section 11 & 16)', () => {
  let adminToken: string;
  let creatorToken: string;
  let creatorId: string;

  beforeAll(async () => {
    // Admin
    const admin = await prisma.user.findFirst({ where: { role: 'ADMIN' } });
    adminToken = generateAccessToken({ userId: admin!.id, role: 'ADMIN' });

    // Isolated test creator with 2,500 PKR available earnings
    const testCreator = await prisma.user.create({
      data: {
        display_name: 'Withdrawal Creator',
        email: `withdrawal_creator_${Date.now()}@test.com`,
        password_hash: 'hash',
        role: 'CREATOR',
      },
    });
    creatorId = testCreator.id;
    creatorToken = generateAccessToken({ userId: creatorId, role: 'CREATOR' });

    await prisma.creatorProfile.create({
      data: {
        user_id: creatorId,
        creator_status: 'APPROVED',
        verification_status: 'VERIFIED',
        monetization_enabled: true,
      },
    });

    await prisma.creatorWallet.create({
      data: {
        creator_id: creatorId,
        available_amount: 2500.0,
        reserved_amount: 0.0,
        withdrawn_amount: 0.0,
        currency: 'PKR',
      },
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  test('Withdrawal request rejects amounts below minimum threshold (PKR 1,000)', async () => {
    const res = await request(app)
      .post('/api/withdrawals/request')
      .set('Authorization', `Bearer ${creatorToken}`)
      .send({
        amount: 500, // Below 1,000 PKR minimum
        currency: 'PKR',
        payout_method: 'EASYPAISA',
        payout_details: {
          accountTitle: 'Creator Title',
          accountNumber: '03001234567',
        },
      });

    expect(res.status).toBe(500);
    expect(res.body.error).toContain('must be at least 1000 PKR');
  });

  test('Valid withdrawal request atomically reserves balance and moves to PENDING state', async () => {
    const res = await request(app)
      .post('/api/withdrawals/request')
      .set('Authorization', `Bearer ${creatorToken}`)
      .send({
        amount: 1500,
        currency: 'PKR',
        payout_method: 'EASYPAISA',
        payout_details: {
          accountTitle: 'Ayesha Khan',
          accountNumber: '03001234567',
        },
      });

    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('PENDING');

    // Verify creator wallet: available decreased from 2500 to 1000, reserved increased to 1500
    const wallet = await prisma.creatorWallet.findUnique({ where: { creator_id: creatorId } });
    expect(wallet?.available_amount).toBe(1000.0);
    expect(wallet?.reserved_amount).toBe(1500.0);
  });

  test('Duplicate withdrawal request is blocked while an existing request is pending', async () => {
    const res = await request(app)
      .post('/api/withdrawals/request')
      .set('Authorization', `Bearer ${creatorToken}`)
      .send({
        amount: 1000,
        currency: 'PKR',
        payout_method: 'BANK_TRANSFER',
        payout_details: {
          accountTitle: 'Ayesha Khan',
          accountNumber: 'PK00BANK123456',
        },
      });

    expect(res.status).toBe(500);
    expect(res.body.error).toContain('already have a pending withdrawal request');
  });

  test('Admin rejection releases reserved amount back to available balance', async () => {
    const pendingRequest = await prisma.withdrawalRequest.findFirst({
      where: { creator_id: creatorId, status: 'PENDING' },
    });

    const res = await request(app)
      .post(`/api/withdrawals/${pendingRequest!.id}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        action: 'REJECT',
        reason: 'Account title mismatch in official bank records',
      });

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('REJECTED');

    // Verify wallet: reserved is released back to available (1000 + 1500 = 2500)
    const wallet = await prisma.creatorWallet.findUnique({ where: { creator_id: creatorId } });
    expect(wallet?.reserved_amount).toBe(0.0);
    expect(wallet?.available_amount).toBe(2500.0);
  });

  test('Admin payout approval and mark paid updates withdrawn_amount atomically', async () => {
    // Submit a new valid request
    const reqRes = await request(app)
      .post('/api/withdrawals/request')
      .set('Authorization', `Bearer ${creatorToken}`)
      .send({
        amount: 1200,
        currency: 'PKR',
        payout_method: 'JAZZCASH',
        payout_details: {
          accountTitle: 'Ayesha Khan',
          accountNumber: '03009876543',
        },
      });

    const requestId = reqRes.body.data.id;

    // Admin marks as paid
    const paidRes = await request(app)
      .post(`/api/withdrawals/${requestId}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        action: 'MARK_PAID',
      });

    expect(paidRes.status).toBe(200);
    expect(paidRes.body.data.status).toBe('PAID');
    expect(paidRes.body.data.provider_reference).toBeDefined();

    // Verify wallet: reserved decreased by 1200, withdrawn increased by 1200
    const wallet = await prisma.creatorWallet.findUnique({ where: { creator_id: creatorId } });
    expect(wallet?.reserved_amount).toBe(0.0);
    expect(wallet?.withdrawn_amount).toBe(1200.0);
    expect(wallet?.available_amount).toBe(1300.0);
  });

  test('Withdrawal request exactly at PKR 1,000 threshold succeeds', async () => {
    // Current available is 1300 PKR. Request exactly 1000 PKR.
    const res = await request(app)
      .post('/api/withdrawals/request')
      .set('Authorization', `Bearer ${creatorToken}`)
      .send({
        amount: 1000,
        currency: 'PKR',
        payout_method: 'EASYPAISA',
        payout_details: {
          accountTitle: 'Ayesha Khan',
          accountNumber: '03001234567',
        },
      });

    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('PENDING');
    expect(res.body.data.amount).toBe(1000);

    // Clean up request by rejecting it to restore available balance
    await request(app)
      .post(`/api/withdrawals/${res.body.data.id}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'REJECT', reason: 'Test cleanup' });
  });

  test('Withdrawal request fails when creator has insufficient available balance', async () => {
    // Current available is 1300 PKR. Attempting to withdraw 5,000 PKR.
    const res = await request(app)
      .post('/api/withdrawals/request')
      .set('Authorization', `Bearer ${creatorToken}`)
      .send({
        amount: 5000,
        currency: 'PKR',
        payout_method: 'EASYPAISA',
        payout_details: {
          accountTitle: 'Ayesha Khan',
          accountNumber: '03001234567',
        },
      });

    expect(res.status).toBe(500);
    expect(res.body.error).toContain('Insufficient available earnings');
  });

  test('Concurrent withdrawal attempts only permit one request while rejecting the duplicate', async () => {
    // Fire two simultaneous requests
    const [res1, res2] = await Promise.all([
      request(app)
        .post('/api/withdrawals/request')
        .set('Authorization', `Bearer ${creatorToken}`)
        .send({
          amount: 1000,
          currency: 'PKR',
          payout_method: 'EASYPAISA',
          payout_details: { accountTitle: 'Ayesha Khan', accountNumber: '03001234567' },
        }),
      request(app)
        .post('/api/withdrawals/request')
        .set('Authorization', `Bearer ${creatorToken}`)
        .send({
          amount: 1000,
          currency: 'PKR',
          payout_method: 'EASYPAISA',
          payout_details: { accountTitle: 'Ayesha Khan', accountNumber: '03001234567' },
        }),
    ]);

    const statuses = [res1.status, res2.status];
    // Exactly one must succeed (201) and the other must be blocked (500)
    expect(statuses).toContain(201);
    expect(statuses).toContain(500);

    // Clean up the created pending request
    const pending = await prisma.withdrawalRequest.findFirst({
      where: { creator_id: creatorId, status: 'PENDING' },
    });
    if (pending) {
      await request(app)
        .post(`/api/withdrawals/${pending.id}/review`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ action: 'REJECT', reason: 'Test cleanup' });
    }
  });

  test('Admin can list all withdrawals and all users via dedicated admin endpoints', async () => {
    const withRes = await request(app)
      .get('/api/admin/withdrawals')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(withRes.status).toBe(200);
    expect(Array.isArray(withRes.body.data.withdrawals)).toBe(true);

    const userRes = await request(app)
      .get('/api/admin/users?role=CREATOR')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(userRes.status).toBe(200);
    expect(Array.isArray(userRes.body.data.users)).toBe(true);
  });
});
