import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import prisma from './prisma';
import { hashPassword } from '../utils/password';

async function syncSchemaIfNeeded(): Promise<void> {
  try {
    await prisma.user.count();
    await prisma.payoutAccount.count();
    return;
  } catch {
    console.log('🛠️ Database schema incomplete in runtime location — initializing tables...');
  }

  // Try Prisma CLI using current Node executable first
  try {
    const prismaCli = path.join(process.cwd(), 'node_modules', 'prisma', 'build', 'index.js');
    if (fs.existsSync(prismaCli)) {
      execFileSync(process.execPath, [prismaCli, 'db', 'push', '--accept-data-loss', '--skip-generate'], {
        stdio: 'inherit',
        env: process.env,
      });
      await prisma.user.count();
      await prisma.payoutAccount.count();
      return;
    }
  } catch (cliErr) {
    console.warn('⚠️ Prisma CLI runtime push fallback triggered:', cliErr);
  }

  // Fallback: Apply idempotent SQLite DDL directly via PrismaClient (zero subprocess needed)
  try {
    const initSqlPath = path.join(process.cwd(), 'prisma', 'init.sql');
    if (fs.existsSync(initSqlPath)) {
      const sqlContent = fs.readFileSync(initSqlPath, 'utf8');
      const statements = sqlContent
        .split(/;\s*(?:\r?\n|$)/)
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
      for (const stmt of statements) {
        await prisma.$executeRawUnsafe(stmt).catch(() => {});
      }
    }
    // Safe column upgrade for legacy User tables lacking username
    await prisma.$executeRawUnsafe('ALTER TABLE "User" ADD COLUMN "username" TEXT;').catch(() => {});
    await prisma.$executeRawUnsafe('CREATE UNIQUE INDEX IF NOT EXISTS "User_username_key" ON "User"("username");').catch(() => {});
  } catch (ddlErr) {
    console.error('❌ SQLite fallback DDL failed:', ddlErr);
  }
}

/**
 * Automatically populates initial settings, coin packages, gifts, demo accounts,
 * and sample reels/streams on first startup when the database is empty.
 */
export async function ensureInitialDatabaseSeeded(): Promise<void> {
  try {
    await syncSchemaIfNeeded();

    const existingUsers = await prisma.user.count();
    if (existingUsers > 0) {
      // Backfill missing usernames for legacy accounts
      const legacyUsers = await prisma.user.findMany({
        where: { username: null },
        select: { id: true, display_name: true, email: true },
      });
      for (const u of legacyUsers) {
        const base = (u.email?.split('@')[0] || u.display_name || 'user')
          .toLowerCase()
          .replace(/[^a-z0-9_]/g, '_')
          .replace(/_+/g, '_')
          .slice(0, 18);
        const candidate = `${base || 'user'}_${u.id.slice(0, 4)}`;
        await prisma.user.update({ where: { id: u.id }, data: { username: candidate } }).catch(() => {});
      }
      return;
    }

    console.log('🌱 Empty database detected — initializing ConnectLive default catalog...');

    const defaultSettings = [
      { setting_key: 'PLATFORM_COMMISSION_PERCENT', setting_value: '20', description: 'Default platform commission (%)' },
      { setting_key: 'FREE_CALL_DURATION_SECONDS', setting_value: '15', description: 'Free call duration (seconds)' },
      { setting_key: 'MIN_WITHDRAWAL_PKR', setting_value: '1000', currency_or_scope: 'PKR', description: 'Min PKR payout' },
      { setting_key: 'MIN_WITHDRAWAL_USD', setting_value: '10', currency_or_scope: 'USD', description: 'Min USD payout' },
      { setting_key: 'MIN_CALL_RATE_COINS', setting_value: '10', description: 'Min call coins/min' },
      { setting_key: 'MAX_CALL_RATE_COINS', setting_value: '1000', description: 'Max call coins/min' },
      { setting_key: 'MIN_MESSAGE_RATE_COINS', setting_value: '1', description: 'Min message coins' },
      { setting_key: 'MAX_MESSAGE_RATE_COINS', setting_value: '100', description: 'Max message coins' },
      { setting_key: 'COIN_VALUATION_PKR', setting_value: '1.0', currency_or_scope: 'PKR', description: '1 coin = 1 PKR' },
    ];
    for (const s of defaultSettings) {
      await prisma.appSetting.upsert({ where: { setting_key: s.setting_key }, update: {}, create: s });
    }

    const pkgCount = await prisma.coinPackage.count();
    if (pkgCount === 0) {
      await prisma.coinPackage.createMany({
        data: [
          { name: 'Starter Pack', coins: 100, bonus_coins: 10, price: 150.0, currency: 'PKR', badge: 'Popular', sort_order: 1 },
          { name: 'Pro Pack', coins: 300, bonus_coins: 50, price: 400.0, currency: 'PKR', badge: 'Best Value', sort_order: 2 },
          { name: 'VIP Creator Fan', coins: 1000, bonus_coins: 250, price: 1200.0, currency: 'PKR', badge: 'VIP', sort_order: 3 },
          { name: 'Diamond Whale', coins: 3000, bonus_coins: 1000, price: 3500.0, currency: 'PKR', badge: 'Exclusive', sort_order: 4 },
        ],
      });
    }

    const giftCount = await prisma.giftItem.count();
    if (giftCount === 0) {
      await prisma.giftItem.createMany({
        data: [
          { name: 'Rose', emoji: '🌹', coin_cost: 5, animation_type: 'HEART', sort_order: 1 },
          { name: 'Love Heart', emoji: '❤️', coin_cost: 15, animation_type: 'HEART', sort_order: 2 },
          { name: 'Fire Flame', emoji: '🔥', coin_cost: 30, animation_type: 'FIRE', sort_order: 3 },
          { name: 'Sparkle Star', emoji: '✨', coin_cost: 50, animation_type: 'SPARKLE', sort_order: 4 },
          { name: 'Sports Car', emoji: '🏎️', coin_cost: 150, animation_type: 'ROCKET', sort_order: 5 },
          { name: 'Royal Crown', emoji: '👑', coin_cost: 300, animation_type: 'CROWN', sort_order: 6 },
          { name: 'Galaxy Rocket', emoji: '🚀', coin_cost: 500, animation_type: 'ROCKET', sort_order: 7 },
        ],
      });
    }

    const [adminHash, creatorHash, userHash] = await Promise.all([
      hashPassword('Admin@123456'),
      hashPassword('Creator@123456'),
      hashPassword('User@123456'),
    ]);

    const admin = await prisma.user.create({
      data: {
        username: 'admin',
        display_name: 'System Administrator',
        email: 'admin@connectlive.com',
        password_hash: adminHash,
        role: 'ADMIN',
        country_code: 'US',
        account_status: 'ACTIVE',
      },
    });
    await prisma.coinWallet.create({ data: { user_id: admin.id, available_coins: 10000, reserved_coins: 0 } });

    const creator1 = await prisma.user.create({
      data: {
        username: 'ayesha_khan',
        display_name: 'Ayesha Khan',
        email: 'ayesha.creator@connectlive.com',
        password_hash: creatorHash,
        role: 'CREATOR',
        country_code: 'PK',
        preferred_language: 'ur',
        bio: 'Fashion designer, digital artist & friendly talk host. Let us connect live!',
        avatar_url: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=200&h=200&fit=crop',
        is_online: true,
      },
    });
    await prisma.creatorProfile.create({
      data: {
        user_id: creator1.id,
        creator_status: 'APPROVED',
        verification_status: 'VERIFIED',
        monetization_enabled: true,
        category: 'Lifestyle & Art',
        followers_count: 1420,
        total_calls_count: 85,
        rating: 4.9,
      },
    });
    await prisma.creatorRate.create({ data: { creator_id: creator1.id, video_coins_per_minute: 60, message_coins: 5 } });
    await prisma.creatorWallet.create({ data: { creator_id: creator1.id, available_amount: 5400.0, currency: 'PKR' } });
    await prisma.coinWallet.create({ data: { user_id: creator1.id, available_coins: 200, reserved_coins: 0 } });

    const user1 = await prisma.user.create({
      data: {
        username: 'john_miller',
        display_name: 'John Miller',
        email: 'john.user@connectlive.com',
        password_hash: userHash,
        role: 'USER',
        country_code: 'US',
        bio: 'Music enthusiast & tech geek looking to meet awesome creators.',
        avatar_url: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=200&h=200&fit=crop',
        is_online: true,
      },
    });
    await prisma.coinWallet.create({ data: { user_id: user1.id, available_coins: 500, reserved_coins: 0 } });

    await prisma.reel.create({
      data: {
        author_id: creator1.id,
        title: 'Studio Vibes & Fashion Sketches ✨',
        caption: 'Working on new evening designs today! Drop a heart if you love violet aesthetic 💜 #ConnectLive',
        video_url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
        thumbnail_url: 'https://images.unsplash.com/photo-1515886657613-9f3515b0c78f?w=600&fit=crop',
        music_name: 'Ayesha Studio Mix',
        likes_count: 142,
        comments_count: 18,
        views_count: 1240,
      },
    });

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

    console.log('✅ ConnectLive auto-seed complete!');
  } catch (err) {
    console.warn('⚠️ Auto-seed check skipped or failed:', err);
  }
}
