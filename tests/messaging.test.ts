import request from 'supertest';
import app from '../src/app';
import prisma from '../src/lib/prisma';
import { generateAccessToken } from '../src/utils/jwt';

describe('Messaging & Paid Messages Tests (Section 7 & 16)', () => {
  let userToken: string;
  let userId: string;
  let creatorToken: string;
  let creatorId: string;

  beforeAll(async () => {
    const testSender = await prisma.user.create({
      data: {
        display_name: 'Chat Sender',
        email: `chat_sender_${Date.now()}@test.com`,
        password_hash: 'hash',
        role: 'USER',
      },
    });
    userId = testSender.id;
    userToken = generateAccessToken({ userId, role: 'USER' });

    // User has 20 coins
    await prisma.coinWallet.create({
      data: { user_id: userId, available_coins: 20, reserved_coins: 0 },
    });

    const testRecipient = await prisma.user.create({
      data: {
        display_name: 'Chat Creator',
        email: `chat_creator_${Date.now()}@test.com`,
        password_hash: 'hash',
        role: 'CREATOR',
      },
    });
    creatorId = testRecipient.id;
    creatorToken = generateAccessToken({ userId: creatorId, role: 'CREATOR' });

    await prisma.creatorProfile.create({
      data: {
        user_id: creatorId,
        creator_status: 'APPROVED',
        verification_status: 'VERIFIED',
        monetization_enabled: true,
      },
    });

    // Creator charges 5 coins per message
    await prisma.creatorRate.create({
      data: {
        creator_id: creatorId,
        video_coins_per_minute: 60,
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

  test('Sending message to monetized creator charges configured message coins and credits creator', async () => {
    const res = await request(app)
      .post('/api/messages/send')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        receiver_id: creatorId,
        content: 'Hello, I loved your latest live stream!',
      });

    expect(res.status).toBe(201);
    expect(res.body.data.coin_charge).toBe(5);

    // Verify sender wallet deducted: 20 - 5 = 15 coins
    const senderWallet = await prisma.coinWallet.findUnique({ where: { user_id: userId } });
    expect(senderWallet?.available_coins).toBe(15);

    // Verify creator wallet credited: 5 gross - 20% (1 PKR) = 4 PKR
    const creatorWallet = await prisma.creatorWallet.findUnique({ where: { creator_id: creatorId } });
    expect(creatorWallet?.available_amount).toBe(4.0);
  });

  test('Messaging is blocked if sender has insufficient coins for paid message', async () => {
    // Empty user wallet
    await prisma.coinWallet.update({
      where: { user_id: userId },
      data: { available_coins: 2 }, // Creator charges 5 coins
    });

    const res = await request(app)
      .post('/api/messages/send')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        receiver_id: creatorId,
        content: 'Can I message you with insufficient coins?',
      });

    expect(res.status).toBe(500);
    expect(res.body.error).toContain('Insufficient coin balance');
  });

  test('Conversation list and message history retrieves threaded messages and marks as READ', async () => {
    // Refill coins and send a message
    await prisma.coinWallet.update({
      where: { user_id: userId },
      data: { available_coins: 50 },
    });

    await request(app)
      .post('/api/messages/send')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        receiver_id: creatorId,
        content: 'Second message in thread',
      });

    // Callee reads messages
    const historyRes = await request(app)
      .get(`/api/messages/${userId}`)
      .set('Authorization', `Bearer ${creatorToken}`);

    expect(historyRes.status).toBe(200);
    expect(historyRes.body.data.length).toBeGreaterThanOrEqual(1);

    // Verify delivery status updated to READ
    const latestMessage = await prisma.privateMessage.findFirst({
      where: { sender_id: userId, receiver_id: creatorId },
      orderBy: { created_at: 'desc' },
    });
    expect(latestMessage?.delivery_status).toBe('READ');
  });
});
