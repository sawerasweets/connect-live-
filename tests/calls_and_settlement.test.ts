import request from 'supertest';
import app from '../src/app';
import prisma from '../src/lib/prisma';
import { generateAccessToken } from '../src/utils/jwt';
import { CallService } from '../src/services/call.service';

describe('Video Calls, Free-Limit & Paid Settlement Tests (Section 6 & 16)', () => {
  let userToken: string;
  let userId: string;
  let creatorToken: string;
  let creatorId: string;

  beforeAll(async () => {
    // Create isolated user and creator for call testing
    const testCaller = await prisma.user.create({
      data: {
        display_name: 'Caller User',
        email: `caller_${Date.now()}@test.com`,
        password_hash: 'hash',
        role: 'USER',
      },
    });
    userId = testCaller.id;
    userToken = generateAccessToken({ userId, role: 'USER' });

    // Give caller 100 available coins
    await prisma.coinWallet.create({
      data: { user_id: userId, available_coins: 100, reserved_coins: 0 },
    });

    const testCreator = await prisma.user.create({
      data: {
        display_name: 'Creator Call Recipient',
        email: `creator_${Date.now()}@test.com`,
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

    await prisma.creatorRate.create({
      data: {
        creator_id: creatorId,
        video_coins_per_minute: 60, // 60 coins/min
        message_coins: 5,
      },
    });

    await prisma.creatorWallet.create({
      data: {
        creator_id: creatorId,
        available_amount: 0,
        currency: 'PKR',
      },
    });

    await prisma.appSetting.upsert({
      where: { setting_key: 'PLATFORM_COMMISSION_PERCENT' },
      update: { setting_value: '20' },
      create: { setting_key: 'PLATFORM_COMMISSION_PERCENT', setting_value: '20' },
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  test('Free call is initiated, enforces 15-second limit, and records anti-abuse entry', async () => {
    // Initiate free call
    const res = await request(app)
      .post('/api/calls/initiate')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        creator_id: creatorId,
        call_type: 'FREE',
      });

    expect(res.status).toBe(201);
    expect(res.body.data.callType).toBe('FREE');
    expect(res.body.data.maxDurationSeconds).toBe(15);

    const sessionId = res.body.data.session.id;

    // Callee accepts
    await request(app)
      .post(`/api/calls/${sessionId}/accept`)
      .set('Authorization', `Bearer ${creatorToken}`);

    // End call with reason FREE_LIMIT_REACHED
    const endRes = await request(app)
      .post(`/api/calls/${sessionId}/end`)
      .set('Authorization', `Bearer ${userToken}`)
      .send({ reason: 'FREE_LIMIT_REACHED' });

    expect(endRes.status).toBe(200);
    expect(endRes.body.data.coin_charge).toBe(0);

    // Immediate second free call to same creator should be rejected by anti-abuse rules
    const abuseRes = await request(app)
      .post('/api/calls/initiate')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        creator_id: creatorId,
        call_type: 'FREE',
      });

    expect(abuseRes.status).toBe(500);
    expect(abuseRes.body.error).toContain('Free call limit reached for this creator');
  });

  test('Paid call reserves coins upfront and rejects if balance is insufficient', async () => {
    // Try to call with an empty wallet user
    const poorUser = await prisma.user.create({
      data: { display_name: 'Poor User', password_hash: 'x', role: 'USER' },
    });
    const poorToken = generateAccessToken({ userId: poorUser.id, role: 'USER' });
    await prisma.coinWallet.create({
      data: { user_id: poorUser.id, available_coins: 10, reserved_coins: 0 },
    });

    const failRes = await request(app)
      .post('/api/calls/initiate')
      .set('Authorization', `Bearer ${poorToken}`)
      .send({
        creator_id: creatorId,
        call_type: 'PAID',
      });

    expect(failRes.status).toBe(500);
    expect(failRes.body.error).toContain('Insufficient coin balance');
  });

  test('Paid call reserves balance, settles upon completion, and credits creator with commission deducted', async () => {
    // Caller has 100 coins. Rate is 60 coins/minute.
    const walletBefore = await prisma.coinWallet.findUnique({ where: { user_id: userId } });
    expect(walletBefore?.available_coins).toBe(100);

    // 1. Initiate paid call -> reserves 60 coins
    const callRes = await request(app)
      .post('/api/calls/initiate')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        creator_id: creatorId,
        call_type: 'PAID',
      });

    expect(callRes.status).toBe(201);
    const sessionId = callRes.body.data.session.id;

    const walletDuringCall = await prisma.coinWallet.findUnique({ where: { user_id: userId } });
    expect(walletDuringCall?.available_coins).toBe(40);
    expect(walletDuringCall?.reserved_coins).toBe(60);

    // 2. Accept call
    await request(app)
      .post(`/api/calls/${sessionId}/accept`)
      .set('Authorization', `Bearer ${creatorToken}`);

    // Set started_at to 15 seconds in the past to test verified duration billing
    await prisma.videoSession.update({
      where: { id: sessionId },
      data: { started_at: new Date(Date.now() - 15000) },
    });

    // 3. End call
    const endRes = await request(app)
      .post(`/api/calls/${sessionId}/end`)
      .set('Authorization', `Bearer ${userToken}`)
      .send({ reason: 'USER_HANGUP' });

    expect(endRes.status).toBe(200);

    // 4. Verify wallet settled
    const walletAfter = await prisma.coinWallet.findUnique({ where: { user_id: userId } });
    expect(walletAfter?.reserved_coins).toBe(0);
    expect(walletAfter?.available_coins).toBe(40); // 100 - 60 = 40

    // 5. Verify creator wallet received earnings (60 coins * 1 PKR = 60 PKR gross. 20% commission = 12 PKR. Creator share = 48 PKR)
    const creatorWallet = await prisma.creatorWallet.findUnique({ where: { creator_id: creatorId } });
    expect(creatorWallet?.available_amount).toBe(48.0);
  });

  test('Rejected paid call refunds all reserved coins back to available balance', async () => {
    // Caller has 40 coins. Add 50 coins to have 90.
    await prisma.coinWallet.update({
      where: { user_id: userId },
      data: { available_coins: 90 },
    });

    const callRes = await request(app)
      .post('/api/calls/initiate')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        creator_id: creatorId,
        call_type: 'PAID',
      });

    const sessionId = callRes.body.data.session.id;

    // Creator rejects call
    const rejectRes = await request(app)
      .post(`/api/calls/${sessionId}/reject`)
      .set('Authorization', `Bearer ${creatorToken}`)
      .send({ reason: 'CREATOR_BUSY' });

    expect(rejectRes.status).toBe(200);

    // Verify all 60 reserved coins were refunded back to available
    const walletAfterReject = await prisma.coinWallet.findUnique({ where: { user_id: userId } });
    expect(walletAfterReject?.reserved_coins).toBe(0);
    expect(walletAfterReject?.available_coins).toBe(90);
  });
});
