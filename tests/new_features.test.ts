import request from 'supertest';
import app from '../src/app';
import prisma from '../src/lib/prisma';
import { generateAccessToken } from '../src/utils/jwt';

describe('New Features Integration Tests (Social, Reels, Live Gifts, Tasks, Games)', () => {
  let userToken: string;
  let userId: string;
  let creatorToken: string;
  let creatorId: string;
  let giftId: string;
  let streamId: string;
  let reelId: string;

  beforeAll(async () => {
    const user = await prisma.user.create({
      data: {
        display_name: 'Feature Tester User',
        email: `feature_user_${Date.now()}@test.com`,
        password_hash: 'hash',
        role: 'USER',
        bio: 'Testing all awesome social features!',
        country_code: 'PK',
      },
    });
    userId = user.id;
    userToken = generateAccessToken({ userId, role: 'USER' });

    await prisma.coinWallet.create({
      data: { user_id: userId, available_coins: 500, reserved_coins: 0 },
    });

    const creator = await prisma.user.create({
      data: {
        display_name: 'Feature Tester Host',
        email: `feature_host_${Date.now()}@test.com`,
        password_hash: 'hash',
        role: 'CREATOR',
        country_code: 'PK',
      },
    });
    creatorId = creator.id;
    creatorToken = generateAccessToken({ userId: creatorId, role: 'CREATOR' });

    await prisma.creatorProfile.create({
      data: {
        user_id: creatorId,
        creator_status: 'APPROVED',
        verification_status: 'VERIFIED',
        monetization_enabled: true,
        followers_count: 10,
      },
    });

    await prisma.creatorWallet.create({
      data: { creator_id: creatorId, available_amount: 0, currency: 'PKR' },
    });

    await prisma.appSetting.upsert({
      where: { setting_key: 'PLATFORM_COMMISSION_PERCENT' },
      update: { setting_value: '20' },
      create: { setting_key: 'PLATFORM_COMMISSION_PERCENT', setting_value: '20' },
    });

    // Ensure at least one GiftItem exists
    let gift = await prisma.giftItem.findFirst({ where: { is_active: true } });
    if (!gift) {
      gift = await prisma.giftItem.create({
        data: { name: 'Test Rose', emoji: '🌹', coin_cost: 5, animation_type: 'HEART', sort_order: 1 },
      });
    }
    giftId = gift.id;
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: [userId, creatorId] } } });
    await prisma.$disconnect();
  });

  test('Follow/Unfollow toggles follower count and updates profile stats', async () => {
    const followRes = await request(app)
      .post(`/api/social/follow/${creatorId}`)
      .set('Authorization', `Bearer ${userToken}`);
    expect(followRes.status).toBe(200);
    expect(followRes.body.data.is_following).toBe(true);

    const profileRes = await request(app)
      .get(`/api/users/profile/${creatorId}`)
      .set('Authorization', `Bearer ${userToken}`);
    expect(profileRes.status).toBe(200);
    expect(profileRes.body.data.is_following).toBe(true);
    expect(profileRes.body.data.followers_count).toBe(11);

    const followersList = await request(app)
      .get(`/api/social/followers/${creatorId}`)
      .set('Authorization', `Bearer ${userToken}`);
    expect(followersList.status).toBe(200);
    expect(followersList.body.data.some((f: any) => f.id === userId)).toBe(true);
  });

  test('Reels create, feed, like, comment, and view tracking work end-to-end', async () => {
    const createRes = await request(app)
      .post('/api/reels')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        title: 'My First Test Reel',
        caption: 'Hello ConnectLive!',
        video_url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
        music_name: 'Test Beats',
      });
    expect(createRes.status).toBe(201);
    reelId = createRes.body.data.id;

    const feedRes = await request(app)
      .get('/api/reels')
      .set('Authorization', `Bearer ${userToken}`);
    expect(feedRes.status).toBe(200);
    expect(feedRes.body.data.reels.some((r: any) => r.id === reelId)).toBe(true);

    const likeRes = await request(app)
      .post(`/api/reels/${reelId}/like`)
      .set('Authorization', `Bearer ${userToken}`);
    expect(likeRes.status).toBe(200);
    expect(likeRes.body.data.is_liked).toBe(true);
    expect(likeRes.body.data.likes_count).toBe(1);

    const commentRes = await request(app)
      .post(`/api/reels/${reelId}/comments`)
      .set('Authorization', `Bearer ${userToken}`)
      .send({ content: 'Awesome video!' });
    expect(commentRes.status).toBe(201);
    expect(commentRes.body.data.comments_count).toBe(1);

    const viewRes = await request(app)
      .post(`/api/reels/${reelId}/view`)
      .set('Authorization', `Bearer ${userToken}`);
    expect(viewRes.status).toBe(200);
    expect(viewRes.body.data.views_count).toBe(1);
  });

  test('Live streaming lifecycle and atomic Gift sending with commission split work properly', async () => {
    const startRes = await request(app)
      .post('/api/live/start')
      .set('Authorization', `Bearer ${creatorToken}`)
      .send({ title: 'Evening Chill Stream', category: 'Music' });
    expect(startRes.status).toBe(201);
    streamId = startRes.body.data.id;

    const activeRes = await request(app)
      .get('/api/live/streams')
      .set('Authorization', `Bearer ${userToken}`);
    expect(activeRes.status).toBe(200);
    expect(activeRes.body.data.some((s: any) => s.id === streamId)).toBe(true);

    const giftRes = await request(app)
      .post(`/api/live/streams/${streamId}/gift`)
      .set('Authorization', `Bearer ${userToken}`)
      .send({ gift_id: giftId, quantity: 2 });
    expect(giftRes.status).toBe(200);

    const giftItem = await prisma.giftItem.findUnique({ where: { id: giftId } });
    const expectedCoins = (giftItem?.coin_cost || 5) * 2;
    expect(giftRes.body.data.total_gifts_coins).toBe(expectedCoins);
    expect(giftRes.body.data.sender_available_coins).toBe(500 - expectedCoins);

    // Check host creator wallet received 80% (after 20% commission)
    const creatorWallet = await prisma.creatorWallet.findUnique({ where: { creator_id: creatorId } });
    expect(creatorWallet?.available_amount).toBeCloseTo(expectedCoins * 0.8, 2);

    const endRes = await request(app)
      .post(`/api/live/streams/${streamId}/end`)
      .set('Authorization', `Bearer ${creatorToken}`);
    expect(endRes.status).toBe(200);
    expect(endRes.body.data.status).toBe('ENDED');
  });

  test('Mini-games run server-side RNG and update wallet atomically', async () => {
    const walletBefore = await prisma.coinWallet.findUnique({ where: { user_id: userId } });
    const diceRes = await request(app)
      .post('/api/engagement/games/play')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ game_type: 'DICE_ROLL', bet_coins: 10, choice: 'HIGH' });

    expect(diceRes.status).toBe(200);
    expect(diceRes.body.data.bet_coins).toBe(10);
    expect(diceRes.body.data.available_coins).toBe(
      (walletBefore?.available_coins || 0) + diceRes.body.data.net_coins
    );
  });

  test('Engagement tasks track completion and prevent double claims', async () => {
    const tasksRes = await request(app)
      .get('/api/engagement/tasks')
      .set('Authorization', `Bearer ${userToken}`);
    expect(tasksRes.status).toBe(200);
    const completeProfileTask = tasksRes.body.data.find((t: any) => t.key === 'COMPLETE_PROFILE');
    expect(completeProfileTask.can_claim).toBe(true);

    const claimRes = await request(app)
      .post('/api/engagement/tasks/COMPLETE_PROFILE/claim')
      .set('Authorization', `Bearer ${userToken}`);
    expect(claimRes.status).toBe(200);
    expect(claimRes.body.data.coins_awarded).toBe(30);

    // Double claim must fail
    const doubleClaim = await request(app)
      .post('/api/engagement/tasks/COMPLETE_PROFILE/claim')
      .set('Authorization', `Bearer ${userToken}`);
    expect(doubleClaim.status).toBeGreaterThanOrEqual(400);
  });
});
