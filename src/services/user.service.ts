import prisma from '../lib/prisma';

export interface DiscoveryFilters {
  country?: string;
  language?: string;
  onlineOnly?: boolean;
  role?: string;
  query?: string;
  currentUserId?: string;
  limit?: number;
  offset?: number;
}

export class UserService {
  static async getDiscoveryUsers(filters: DiscoveryFilters) {
    const limit = Math.min(filters.limit || 20, 50);
    const offset = filters.offset || 0;

    // Get list of blocked IDs to exclude
    let excludedUserIds: string[] = [];
    if (filters.currentUserId) {
      excludedUserIds.push(filters.currentUserId);
      const blocks = await prisma.block.findMany({
        where: {
          OR: [
            { blocker_id: filters.currentUserId },
            { blocked_id: filters.currentUserId },
          ],
        },
      });
      for (const b of blocks) {
        if (b.blocker_id !== filters.currentUserId) excludedUserIds.push(b.blocker_id);
        if (b.blocked_id !== filters.currentUserId) excludedUserIds.push(b.blocked_id);
      }
    }

    const whereClause: any = {
      account_status: 'ACTIVE',
      id: { notIn: excludedUserIds },
    };

    if (filters.country) {
      whereClause.country_code = filters.country.toUpperCase();
    }

    if (filters.language) {
      whereClause.preferred_language = filters.language.toLowerCase();
    }

    if (filters.onlineOnly) {
      whereClause.is_online = true;
    }

    if (filters.role) {
      whereClause.role = filters.role;
    }

    if (filters.query) {
      whereClause.OR = [
        { display_name: { contains: filters.query } },
        { username: { contains: filters.query } },
        { bio: { contains: filters.query } },
      ];
    }

    const [users, totalCount] = await Promise.all([
      prisma.user.findMany({
        where: whereClause,
        take: limit,
        skip: offset,
        select: {
          id: true,
          username: true,
          display_name: true,
          avatar_url: true,
          bio: true,
          role: true,
          country_code: true,
          preferred_language: true,
          is_online: true,
          creator_profile: {
            select: {
              creator_status: true,
              monetization_enabled: true,
              category: true,
              followers_count: true,
              total_calls_count: true,
              rating: true,
            },
          },
          creator_rate: {
            select: {
              video_coins_per_minute: true,
              message_coins: true,
            },
          },
        },
        orderBy: [
          { is_online: 'desc' },
          { updated_at: 'desc' },
        ],
      }),
      prisma.user.count({ where: whereClause }),
    ]);

    return { users, totalCount, limit, offset };
  }

  static async getUserProfile(targetUserId: string, viewerUserId?: string) {
    const user = await prisma.user.findUnique({
      where: { id: targetUserId },
      select: {
        id: true,
        username: true,
        display_name: true,
        avatar_url: true,
        bio: true,
        role: true,
        country_code: true,
        preferred_language: true,
        is_online: true,
        last_seen: true,
        account_status: true,
        created_at: true,
        creator_profile: true,
        creator_rate: true,
      },
    });

    if (!user) {
      throw new Error('User not found.');
    }

    let isBlocked = false;
    let hasBlockedTarget = false;
    let isFollowing = false;

    if (viewerUserId && viewerUserId !== targetUserId) {
      const [blockRecord, followRecord] = await Promise.all([
        prisma.block.findFirst({
          where: {
            OR: [
              { blocker_id: viewerUserId, blocked_id: targetUserId },
              { blocker_id: targetUserId, blocked_id: viewerUserId },
            ],
          },
        }),
        prisma.follow.findUnique({
          where: {
            follower_id_following_id: { follower_id: viewerUserId, following_id: targetUserId },
          },
        }),
      ]);

      if (blockRecord) {
        if (blockRecord.blocker_id === viewerUserId) hasBlockedTarget = true;
        if (blockRecord.blocked_id === viewerUserId) isBlocked = true;
      }
      isFollowing = !!followRecord;
    }

    const [realFollowersCount, followingCount, reelsCount] = await Promise.all([
      prisma.follow.count({ where: { following_id: targetUserId } }),
      prisma.follow.count({ where: { follower_id: targetUserId } }),
      prisma.reel.count({ where: { author_id: targetUserId } }),
    ]);

    const followersCount = user.creator_profile
      ? Math.max(user.creator_profile.followers_count, realFollowersCount)
      : realFollowersCount;

    return {
      ...user,
      followers_count: followersCount,
      following_count: followingCount,
      reels_count: reelsCount,
      is_following: isFollowing,
      is_blocked_by_viewer: hasBlockedTarget,
      has_blocked_viewer: isBlocked,
    };
  }

  static async updateProfile(userId: string, data: {
    username?: string;
    display_name?: string;
    phone?: string;
    avatar_url?: string;
    bio?: string;
    preferred_language?: string;
    country_code?: string;
  }) {
    let normalizedUsername: string | undefined;
    if (data.username && data.username.trim().length > 0) {
      normalizedUsername = data.username.trim().replace(/^@+/, '').toLowerCase();
      if (!/^[a-z0-9_.]{3,30}$/.test(normalizedUsername)) {
        throw new Error('Username must be 3-30 characters (letters, numbers, _ or .).');
      }
      const existing = await prisma.user.findFirst({
        where: { username: normalizedUsername, id: { not: userId } },
      });
      if (existing) {
        throw new Error('This username is already taken.');
      }
    }

    let normalizedPhone: string | undefined;
    if (data.phone && data.phone.trim().length > 0) {
      normalizedPhone = data.phone.trim();
      const existingPhone = await prisma.user.findFirst({
        where: { phone: normalizedPhone, id: { not: userId } },
      });
      if (existingPhone) {
        throw new Error('This phone number is already linked to another account.');
      }
    }

    return prisma.user.update({
      where: { id: userId },
      data: {
        ...(normalizedUsername && { username: normalizedUsername }),
        ...(data.display_name && { display_name: data.display_name.trim() }),
        ...(normalizedPhone !== undefined && { phone: normalizedPhone }),
        ...(data.avatar_url && { avatar_url: data.avatar_url }),
        ...(data.bio !== undefined && { bio: data.bio }),
        ...(data.preferred_language && { preferred_language: data.preferred_language.toLowerCase() }),
        ...(data.country_code && { country_code: data.country_code.toUpperCase() }),
      },
      select: {
        id: true,
        username: true,
        display_name: true,
        email: true,
        phone: true,
        avatar_url: true,
        bio: true,
        role: true,
        country_code: true,
        preferred_language: true,
      },
    });
  }

  static async blockUser(blockerId: string, blockedId: string) {
    if (blockerId === blockedId) {
      throw new Error('Cannot block yourself.');
    }

    const existing = await prisma.block.findUnique({
      where: {
        blocker_id_blocked_id: { blocker_id: blockerId, blocked_id: blockedId },
      },
    });

    if (existing) {
      return { success: true, message: 'User is already blocked.' };
    }

    await prisma.block.create({
      data: { blocker_id: blockerId, blocked_id: blockedId },
    });

    return { success: true, message: 'User successfully blocked.' };
  }

  static async unblockUser(blockerId: string, blockedId: string) {
    await prisma.block.deleteMany({
      where: { blocker_id: blockerId, blocked_id: blockedId },
    });

    return { success: true, message: 'User successfully unblocked.' };
  }

  static async getBlockedUsers(userId: string) {
    const blocks = await prisma.block.findMany({
      where: { blocker_id: userId },
      include: {
        blocked: {
          select: {
            id: true,
            display_name: true,
            avatar_url: true,
            bio: true,
            role: true,
            country_code: true,
          },
        },
      },
      orderBy: { created_at: 'desc' },
    });

    return blocks.map((b) => ({
      id: b.id,
      blocked_id: b.blocked_id,
      created_at: b.created_at,
      user: b.blocked,
    }));
  }

  static async reportUser(reporterId: string, reportedUserId: string, reason: string, evidence?: string) {
    if (reporterId === reportedUserId) {
      throw new Error('Cannot report yourself.');
    }

    const report = await prisma.report.create({
      data: {
        reporter_id: reporterId,
        reported_user_id: reportedUserId,
        reason,
        evidence_reference: evidence || null,
        status: 'PENDING',
      },
    });

    return report;
  }

  static async setOnlineStatus(userId: string, isOnline: boolean) {
    return prisma.user.update({
      where: { id: userId },
      data: {
        is_online: isOnline,
        last_seen: new Date(),
      },
    });
  }
}
