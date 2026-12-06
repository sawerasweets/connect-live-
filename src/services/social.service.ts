import prisma from '../lib/prisma';

export class SocialService {
  /**
   * Toggle follow/unfollow status between two users.
   * Also keeps CreatorProfile.followers_count in sync if the target has a creator profile.
   */
  static async toggleFollow(followerId: string, followingId: string) {
    if (followerId === followingId) {
      throw new Error('You cannot follow yourself.');
    }

    const target = await prisma.user.findUnique({
      where: { id: followingId },
      select: { id: true, creator_profile: { select: { id: true } } },
    });

    if (!target) {
      throw new Error('Target user not found.');
    }

    return prisma.$transaction(async (tx) => {
      const existing = await tx.follow.findUnique({
        where: {
          follower_id_following_id: { follower_id: followerId, following_id: followingId },
        },
      });

      let isFollowing = false;

      if (existing) {
        await tx.follow.delete({ where: { id: existing.id } });
        isFollowing = false;
        if (target.creator_profile) {
          await tx.creatorProfile.updateMany({
            where: { user_id: followingId, followers_count: { gt: 0 } },
            data: { followers_count: { decrement: 1 } },
          });
        }
      } else {
        await tx.follow.create({
          data: { follower_id: followerId, following_id: followingId },
        });
        isFollowing = true;
        if (target.creator_profile) {
          await tx.creatorProfile.update({
            where: { user_id: followingId },
            data: { followers_count: { increment: 1 } },
          });
        }

        // Send follow notification
        const follower = await tx.user.findUnique({
          where: { id: followerId },
          select: { display_name: true },
        });
        await tx.notification.create({
          data: {
            user_id: followingId,
            type: 'SYSTEM',
            title: 'New Follower!',
            body: `${follower?.display_name || 'Someone'} started following you.`,
            payload: JSON.stringify({ follower_id: followerId }),
          },
        });
      }

      const [followersCount, followingCount] = await Promise.all([
        tx.follow.count({ where: { following_id: followingId } }),
        tx.follow.count({ where: { follower_id: followingId } }),
      ]);

      return {
        is_following: isFollowing,
        followers_count: followersCount,
        following_count: followingCount,
      };
    });
  }

  static async getFollowers(userId: string, viewerId?: string) {
    const follows = await prisma.follow.findMany({
      where: { following_id: userId },
      include: {
        follower: {
          select: {
            id: true,
            display_name: true,
            avatar_url: true,
            bio: true,
            role: true,
            country_code: true,
            is_online: true,
          },
        },
      },
      orderBy: { created_at: 'desc' },
    });

    let viewerFollowingSet = new Set<string>();
    if (viewerId) {
      const viewerFollows = await prisma.follow.findMany({
        where: { follower_id: viewerId },
        select: { following_id: true },
      });
      viewerFollowingSet = new Set(viewerFollows.map((f) => f.following_id));
    }

    return follows.map((f) => ({
      ...f.follower,
      followed_at: f.created_at,
      is_following_by_viewer: viewerFollowingSet.has(f.follower.id),
    }));
  }

  static async getFollowing(userId: string, viewerId?: string) {
    const follows = await prisma.follow.findMany({
      where: { follower_id: userId },
      include: {
        following: {
          select: {
            id: true,
            display_name: true,
            avatar_url: true,
            bio: true,
            role: true,
            country_code: true,
            is_online: true,
          },
        },
      },
      orderBy: { created_at: 'desc' },
    });

    let viewerFollowingSet = new Set<string>();
    if (viewerId) {
      const viewerFollows = await prisma.follow.findMany({
        where: { follower_id: viewerId },
        select: { following_id: true },
      });
      viewerFollowingSet = new Set(viewerFollows.map((f) => f.following_id));
    }

    return follows.map((f) => ({
      ...f.following,
      followed_at: f.created_at,
      is_following_by_viewer: viewerFollowingSet.has(f.following.id),
    }));
  }
}
