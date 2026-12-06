import request from 'supertest';
import app from '../src/app';
import prisma from '../src/lib/prisma';
import { v4 as uuidv4 } from 'uuid';

describe('Auth & User Registration Integration Tests (Section 4 & 16)', () => {
  const uniquePrefix = `test_${Date.now()}`;

  afterAll(async () => {
    await prisma.$disconnect();
  });

  test('User registration succeeds and automatically creates 50 coins welcome bonus wallet', async () => {
    const email = `${uniquePrefix}_user@connectlive.com`;
    const res = await request(app)
      .post('/api/auth/register')
      .send({
        display_name: 'Test Regular User',
        email,
        password: 'Password@123',
        country_code: 'US',
        role: 'USER',
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.tokens.accessToken).toBeDefined();
    expect(res.body.data.tokens.refreshToken).toBeDefined();

    // Verify wallet in database
    const wallet = await prisma.coinWallet.findUnique({
      where: { user_id: res.body.data.user.id },
    });
    expect(wallet?.available_coins).toBe(50);
  });

  test('Creator registration rejects underage applicants (< 18 years old)', async () => {
    const underageDob = new Date();
    underageDob.setFullYear(underageDob.getFullYear() - 16); // 16 years old

    const res = await request(app)
      .post('/api/auth/register')
      .send({
        display_name: 'Minor Applicant',
        email: `${uniquePrefix}_minor@connectlive.com`,
        password: 'Password@123',
        role: 'CREATOR',
        date_of_birth: underageDob.toISOString(),
      });

    expect(res.status).toBe(500); // Or handled validation error
    expect(res.body.error).toContain('legal adult age (18+)');
  });

  test('Login succeeds with valid credentials and fails with wrong password', async () => {
    const email = `login_${uuidv4()}@connectlive.com`;
    const regRes = await request(app)
      .post('/api/auth/register')
      .send({
        display_name: 'Login User',
        email,
        password: 'CorrectPassword123',
      });
    expect(regRes.status).toBe(201);

    // Valid login
    const validRes = await request(app)
      .post('/api/auth/login')
      .send({
        email_or_phone: email,
        password: 'CorrectPassword123',
      });

    expect(validRes.status).toBe(200);
    expect(validRes.body.data.tokens.accessToken).toBeDefined();

    // Invalid password
    const invalidRes = await request(app)
      .post('/api/auth/login')
      .send({
        email_or_phone: email,
        password: 'WrongPassword123',
      });

    expect(invalidRes.status).toBe(500);
    expect(invalidRes.body.error).toContain('Invalid email or password');
  });

  test('Refresh token rotation succeeds and invalidates previous refresh token', async () => {
    const email = `rot_${uuidv4()}@connectlive.com`;
    const regRes = await request(app)
      .post('/api/auth/register')
      .send({
        display_name: 'Rotation User',
        email,
        password: 'Password@123',
      });
    expect(regRes.status).toBe(201);

    const initialRefreshToken = regRes.body.data.tokens.refreshToken;

    const refreshRes = await request(app)
      .post('/api/auth/refresh')
      .send({ refreshToken: initialRefreshToken });

    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.data.accessToken).toBeDefined();
    expect(refreshRes.body.data.refreshToken).toBeDefined();

    // Attempting to reuse the old refresh token should fail
    const replayRes = await request(app)
      .post('/api/auth/refresh')
      .send({ refreshToken: initialRefreshToken });

    expect(replayRes.status).toBe(500);
    expect(replayRes.body.error).toContain('Refresh token is invalid, revoked, or expired');
  });

  test('User can register with username, login with @username, and change password', async () => {
    const uname = `handle_${Date.now()}`;
    const regRes = await request(app)
      .post('/api/auth/register')
      .send({
        username: uname,
        display_name: 'Handle Test User',
        email: `${uname}@connectlive.com`,
        password: 'OldPassword123',
      });

    expect(regRes.status).toBe(201);
    expect(regRes.body.data.user.username).toBe(uname);

    // Login using @username
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({
        email_or_phone: `@${uname}`,
        password: 'OldPassword123',
      });

    expect(loginRes.status).toBe(200);
    const token = loginRes.body.data.tokens.accessToken;

    // Change password
    const chgRes = await request(app)
      .post('/api/auth/change-password')
      .set('Authorization', `Bearer ${token}`)
      .send({
        current_password: 'OldPassword123',
        new_password: 'NewPassword456',
      });
    expect(chgRes.status).toBe(200);
    expect(chgRes.body.success).toBe(true);

    // Login with new password succeeds
    const reLoginRes = await request(app)
      .post('/api/auth/login')
      .send({
        email_or_phone: uname,
        password: 'NewPassword456',
      });
    expect(reLoginRes.status).toBe(200);
  });
});
