import prisma from '../src/lib/prisma';
import { hashPassword } from '../src/utils/password';

async function main() {
  console.log('🌱 Starting ConnectLive Database Seeding...');

  // 1. Seed Initial App Settings
  const defaultSettings = [
    {
      setting_key: 'PLATFORM_COMMISSION_PERCENT',
      setting_value: '20',
      description: 'Default platform commission deducted from creator earnings (%)',
    },
    {
      setting_key: 'FREE_CALL_DURATION_SECONDS',
      setting_value: '15',
      description: 'Strict server-enforced duration for free introductory video calls (seconds)',
    },
    {
      setting_key: 'MIN_WITHDRAWAL_PKR',
      setting_value: '1000',
      currency_or_scope: 'PKR',
      description: 'Minimum withdrawal threshold for PKR payouts',
    },
    {
      setting_key: 'MIN_WITHDRAWAL_USD',
      setting_value: '10',
      currency_or_scope: 'USD',
      description: 'Minimum withdrawal threshold for USD payouts',
    },
    {
      setting_key: 'MIN_CALL_RATE_COINS',
      setting_value: '10',
      description: 'Minimum video call rate creators can charge (coins/min)',
    },
    {
      setting_key: 'MAX_CALL_RATE_COINS',
      setting_value: '1000',
      description: 'Maximum video call rate creators can charge (coins/min)',
    },
    {
      setting_key: 'MIN_MESSAGE_RATE_COINS',
      setting_value: '1',
      description: 'Minimum price per private text message (coins)',
    },
    {
      setting_key: 'MAX_MESSAGE_RATE_COINS',
      setting_value: '100',
      description: 'Maximum price per private text message (coins)',
    },
    {
      setting_key: 'COIN_VALUATION_PKR',
      setting_value: '1.0',
      currency_or_scope: 'PKR',
      description: 'Valuation factor: 1 coin = 1 PKR gross interaction value',
    },
    {
      setting_key: 'SUPPORTED_PAYOUT_METHODS',
      setting_value: '["BANK_TRANSFER","EASYPAISA","JAZZCASH","PAYPAL","STRIPE"]',
      description: 'JSON list of supported payout rails',
    },
  ];

  for (const s of defaultSettings) {
    await prisma.appSetting.upsert({
      where: { setting_key: s.setting_key },
      update: { setting_value: s.setting_value },
      create: s,
    });
  }
  console.log('✅ Default App Settings seeded.');

  // 2. Seed Coin Packages
  const defaultPackages = [
    {
      name: 'Starter Pack',
      coins: 100,
      bonus_coins: 10,
      price: 150.0,
      currency: 'PKR',
      badge: 'Popular',
      sort_order: 1,
    },
    {
      name: 'Pro Pack',
      coins: 300,
      bonus_coins: 50,
      price: 400.0,
      currency: 'PKR',
      badge: 'Best Value',
      sort_order: 2,
    },
    {
      name: 'VIP Creator Fan',
      coins: 1000,
      bonus_coins: 250,
      price: 1200.0,
      currency: 'PKR',
      badge: 'VIP',
      sort_order: 3,
    },
    {
      name: 'Diamond Whale',
      coins: 3000,
      bonus_coins: 1000,
      price: 3500.0,
      currency: 'PKR',
      badge: 'Exclusive',
      sort_order: 4,
    },
  ];

  await prisma.coinPackage.deleteMany({});
  for (const pkg of defaultPackages) {
    await prisma.coinPackage.create({ data: pkg });
  }
  console.log('✅ Coin Packages catalogue seeded.');

  // 3. Seed Administrator Account
  const adminPasswordHash = await hashPassword('Admin@123456');
  const adminUser = await prisma.user.upsert({
    where: { email: 'admin@connectlive.com' },
    update: { role: 'ADMIN', account_status: 'ACTIVE' },
    create: {
      display_name: 'System Administrator',
      email: 'admin@connectlive.com',
      password_hash: adminPasswordHash,
      role: 'ADMIN',
      country_code: 'US',
      preferred_language: 'en',
      account_status: 'ACTIVE',
      avatar_url: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200&h=200&fit=crop',
    },
  });

  await prisma.coinWallet.upsert({
    where: { user_id: adminUser.id },
    update: {},
    create: { user_id: adminUser.id, available_coins: 10000, reserved_coins: 0 },
  });
  console.log(`✅ Administrator seeded: admin@connectlive.com / Admin@123456`);

  // 4. Seed Verified Creators
  const creatorPasswordHash = await hashPassword('Creator@123456');
  const creator1 = await prisma.user.upsert({
    where: { email: 'ayesha.creator@connectlive.com' },
    update: {},
    create: {
      display_name: 'Ayesha Khan',
      email: 'ayesha.creator@connectlive.com',
      password_hash: creatorPasswordHash,
      role: 'CREATOR',
      country_code: 'PK',
      preferred_language: 'ur',
      bio: 'Fashion designer, digital artist & friendly talk host. Let us connect live!',
      avatar_url: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=200&h=200&fit=crop',
      is_online: true,
      account_status: 'ACTIVE',
    },
  });

  await prisma.creatorProfile.upsert({
    where: { user_id: creator1.id },
    update: {},
    create: {
      user_id: creator1.id,
      creator_status: 'APPROVED',
      verification_status: 'VERIFIED',
      monetization_enabled: true,
      approved_at: new Date(),
      id_verified_at: new Date(),
      category: 'Lifestyle & Art',
      followers_count: 1420,
      total_calls_count: 85,
      rating: 4.9,
    },
  });

  await prisma.creatorRate.upsert({
    where: { creator_id: creator1.id },
    update: {},
    create: {
      creator_id: creator1.id,
      video_coins_per_minute: 60,
      message_coins: 5,
    },
  });

  await prisma.creatorWallet.upsert({
    where: { creator_id: creator1.id },
    update: {},
    create: {
      creator_id: creator1.id,
      available_amount: 5400.0,
      pending_amount: 0.0,
      reserved_amount: 0.0,
      withdrawn_amount: 12000.0,
      currency: 'PKR',
    },
  });

  await prisma.coinWallet.upsert({
    where: { user_id: creator1.id },
    update: {},
    create: { user_id: creator1.id, available_coins: 200, reserved_coins: 0 },
  });

  // Creator 2: Zain
  const creator2 = await prisma.user.upsert({
    where: { email: 'zain.creator@connectlive.com' },
    update: {},
    create: {
      display_name: 'Zain Ahmed',
      email: 'zain.creator@connectlive.com',
      password_hash: creatorPasswordHash,
      role: 'CREATOR',
      country_code: 'PK',
      preferred_language: 'en',
      bio: 'Fitness trainer, music producer, and traveler. Ask me anything!',
      avatar_url: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=200&h=200&fit=crop',
      is_online: true,
      account_status: 'ACTIVE',
    },
  });

  await prisma.creatorProfile.upsert({
    where: { user_id: creator2.id },
    update: {},
    create: {
      user_id: creator2.id,
      creator_status: 'APPROVED',
      verification_status: 'VERIFIED',
      monetization_enabled: true,
      approved_at: new Date(),
      id_verified_at: new Date(),
      category: 'Fitness & Music',
      followers_count: 890,
      total_calls_count: 42,
      rating: 4.8,
    },
  });

  await prisma.creatorRate.upsert({
    where: { creator_id: creator2.id },
    update: {},
    create: {
      creator_id: creator2.id,
      video_coins_per_minute: 80,
      message_coins: 10,
    },
  });

  await prisma.creatorWallet.upsert({
    where: { creator_id: creator2.id },
    update: {},
    create: {
      creator_id: creator2.id,
      available_amount: 2200.0,
      pending_amount: 0.0,
      reserved_amount: 0.0,
      withdrawn_amount: 4000.0,
      currency: 'PKR',
    },
  });

  await prisma.coinWallet.upsert({
    where: { user_id: creator2.id },
    update: {},
    create: { user_id: creator2.id, available_coins: 100, reserved_coins: 0 },
  });
  console.log(`✅ Creators seeded: Ayesha Khan & Zain Ahmed`);

  // 5. Seed Regular User
  const userPasswordHash = await hashPassword('User@123456');
  const user1 = await prisma.user.upsert({
    where: { email: 'john.user@connectlive.com' },
    update: {},
    create: {
      display_name: 'John Miller',
      email: 'john.user@connectlive.com',
      password_hash: userPasswordHash,
      role: 'USER',
      country_code: 'US',
      preferred_language: 'en',
      bio: 'Music enthusiast & tech geek looking to meet awesome creators.',
      avatar_url: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=200&h=200&fit=crop',
      is_online: true,
      account_status: 'ACTIVE',
    },
  });

  await prisma.coinWallet.upsert({
    where: { user_id: user1.id },
    update: {},
    create: { user_id: user1.id, available_coins: 500, reserved_coins: 0 },
  });
  console.log(`✅ Regular User seeded: john.user@connectlive.com / User@123456`);

  // 6. Seed Gift Catalogue
  const existingGiftCount = await prisma.giftItem.count();
  if (existingGiftCount === 0) {
    const gifts = [
      { name: 'Rose', emoji: '🌹', coin_cost: 5, animation_type: 'HEART', sort_order: 1 },
      { name: 'Love Heart', emoji: '❤️', coin_cost: 15, animation_type: 'HEART', sort_order: 2 },
      { name: 'Fire Flame', emoji: '🔥', coin_cost: 30, animation_type: 'FIRE', sort_order: 3 },
      { name: 'Sparkle Star', emoji: '✨', coin_cost: 50, animation_type: 'SPARKLE', sort_order: 4 },
      { name: 'Sports Car', emoji: '🏎️', coin_cost: 150, animation_type: 'ROCKET', sort_order: 5 },
      { name: 'Royal Crown', emoji: '👑', coin_cost: 300, animation_type: 'CROWN', sort_order: 6 },
      { name: 'Galaxy Rocket', emoji: '🚀', coin_cost: 500, animation_type: 'ROCKET', sort_order: 7 },
    ];
    for (const g of gifts) {
      await prisma.giftItem.create({ data: g });
    }
    console.log('✅ Live Gift Catalogue seeded (7 items).');
  }

  // 7. Seed Sample Reels
  const existingReelCount = await prisma.reel.count();
  if (existingReelCount === 0) {
    const sampleReels = [
      {
        author_id: creator1.id,
        title: 'Studio Vibes & Fashion Sketches ✨',
        caption: 'Working on new evening designs today! Drop a heart if you love violet aesthetic 💜 #ConnectLive #Design',
        video_url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
        thumbnail_url: 'https://images.unsplash.com/photo-1515886657613-9f3515b0c78f?w=600&fit=crop',
        music_name: 'Ayesha Studio Mix - Original Audio',
        likes_count: 142,
        comments_count: 18,
        views_count: 1240,
      },
      {
        author_id: creator2.id,
        title: 'Evening Guitar Session & Fitness Tips 🎸',
        caption: 'Quick acoustic jam after workout. Join my Live stream tonight! 🔥 #Music #Fitness',
        video_url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerEscapes.mp4',
        thumbnail_url: 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&fit=crop',
        music_name: 'Zain Acoustic Lo-Fi',
        likes_count: 98,
        comments_count: 12,
        views_count: 890,
      },
      {
        author_id: creator1.id,
        title: 'Behind the Scenes Live Q&A Preview 🎥',
        caption: 'Thank you everyone for 1.4K followers! Sending love to all ConnectLive fans 💖',
        video_url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerFun.mp4',
        thumbnail_url: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=600&fit=crop',
        music_name: 'Trending Beat 2026',
        likes_count: 215,
        comments_count: 27,
        views_count: 2100,
      },
    ];
    for (const r of sampleReels) {
      await prisma.reel.create({ data: r });
    }
    console.log('✅ Sample Reels seeded.');
  }

  // 8. Seed Sample Follows & Live Stream
  await prisma.follow.upsert({
    where: {
      follower_id_following_id: { follower_id: user1.id, following_id: creator1.id },
    },
    update: {},
    create: { follower_id: user1.id, following_id: creator1.id },
  });

  const activeLiveCount = await prisma.liveStream.count({ where: { status: 'LIVE' } });
  if (activeLiveCount === 0) {
    await prisma.liveStream.create({
      data: {
        host_id: creator1.id,
        title: 'Late Night Chill, Art & Q&A ✨ Ask Anything!',
        category: 'Lifestyle & Art',
        status: 'LIVE',
        viewer_count: 24,
        total_gifts_coins: 350,
      },
    });
    console.log('✅ Active sample Live Stream seeded.');
  }

  console.log('🎉 Seeding successfully completed!');
}

main()
  .catch((e) => {
    console.error('❌ Seeding failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
