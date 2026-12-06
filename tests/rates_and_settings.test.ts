import request from 'supertest';
import app from '../src/app';
import prisma from '../src/lib/prisma';
import { generateAccessToken } from '../src/utils/jwt';

describe('Admin Settings & Creator Rate Controls (Section 10 & 16)', () => {
  let adminToken: string;
  let userToken: string;
  let creatorToken: string;
  let creatorId: string;
  let adminId: string;

  beforeAll(async () => {
    // Fetch seeded admin
    const admin = await prisma.user.findFirst({ where: { role: 'ADMIN' } });
    adminId = admin!.id;
    adminToken = generateAccessToken({ userId: admin!.id, role: 'ADMIN', email: admin!.email });

    // Fetch seeded creator
    const creator = await prisma.user.findFirst({ where: { role: 'CREATOR' } });
    creatorId = creator!.id;
    creatorToken = generateAccessToken({ userId: creator!.id, role: 'CREATOR', email: creator!.email });

    // Fetch seeded user
    const user = await prisma.user.findFirst({ where: { role: 'USER' } });
    userToken = generateAccessToken({ userId: user!.id, role: 'USER', email: user!.email });
  });

  afterAll(async () => {
    await prisma.appSetting.upsert({
      where: { setting_key: 'PLATFORM_COMMISSION_PERCENT' },
      update: { setting_value: '20' },
      create: { setting_key: 'PLATFORM_COMMISSION_PERCENT', setting_value: '20' },
    });
    await prisma.$disconnect();
  });

  test('Creator can update rates within configured limits', async () => {
    const res = await request(app)
      .put('/api/creators/rates')
      .set('Authorization', `Bearer ${creatorToken}`)
      .send({
        video_coins_per_minute: 75,
        message_coins: 8,
      });

    expect(res.status).toBe(200);
    expect(res.body.data.video_coins_per_minute).toBe(75);
    expect(res.body.data.message_coins).toBe(8);
  });

  test('Creator rate update fails if outside admin-defined limits', async () => {
    // Attempt to set call rate above MAX_CALL_RATE_COINS (1000)
    const res = await request(app)
      .put('/api/creators/rates')
      .set('Authorization', `Bearer ${creatorToken}`)
      .send({
        video_coins_per_minute: 5000,
      });

    expect(res.status).toBe(500);
    expect(res.body.error).toContain('Video call rate must be between');
  });

  test('Non-admin users are denied access to admin setting endpoints', async () => {
    const res = await request(app)
      .put('/api/admin/settings')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        setting_key: 'PLATFORM_COMMISSION_PERCENT',
        setting_value: '25',
        reason: 'Hacking commission',
      });

    expect(res.status).toBe(403);
    expect(res.body.error).toContain('Access denied');
  });

  test('Admin can update platform settings and immutable audit log is generated', async () => {
    const res = await request(app)
      .put('/api/admin/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        setting_key: 'PLATFORM_COMMISSION_PERCENT',
        setting_value: '22',
        reason: 'Periodic financial policy adjustment',
      });

    expect(res.status).toBe(200);
    expect(res.body.data.setting_value).toBe('22');

    // Verify audit log entry
    const auditLog = await prisma.adminAuditLog.findFirst({
      where: {
        target_id: 'PLATFORM_COMMISSION_PERCENT',
        admin_id: adminId,
      },
      orderBy: { created_at: 'desc' },
    });

    expect(auditLog).toBeDefined();
    expect(auditLog?.action).toBe('SETTING_UPDATE');
    expect(auditLog?.new_value).toBe('22');
    expect(auditLog?.reason).toBe('Periodic financial policy adjustment');
  });
});
