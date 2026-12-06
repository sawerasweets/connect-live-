import prisma from '../lib/prisma';

export class ReelService {
  static async getReelsFeed(viewerId?: string, limit = 20, offset = 0) {
    const take = Math.min(Math.max(limit, 1), 50);
    const reels = await prisma.reel.findMany({
      take,
      skip: offset,
      orderBy: { created_at: 'desc' },
      include: {
        author: {
          select: {
            id: true,
            display_name: true,
            avatar_url: true,
            role: true,
            country_code: true,
            is_online: true,
          },
        },
      },
    });

    let likedIds = new Set<string>();
    let followingIds = new Set<string>();

    if (viewerId && reels.length > 0) {
      const reelIds = reels.map((r) => r.id);
      const authorIds = [...new Set(reels.map((r) => r.author_id))];

      const [likes, follows] = await Promise.all([
        prisma.reelLike.findMany({
          where: { user_id: viewerId, reel_id: { in: reelIds } },
          select: { reel_id: true },
        }),
        prisma.follow.findMany({
          where: { follower_id: viewerId, following_id: { in: authorIds } },
          select: { following_id: true },
        }),
      ]);

      likedIds = new Set(likes.map((l) => l.reel_id));
      followingIds = new Set(follows.map((f) => f.following_id));
    }

    const total = await prisma.reel.count();

    return {
      reels: reels.map((r) => ({
        ...r,
        is_liked: likedIds.has(r.id),
        is_following_author: followingIds.has(r.author_id),
      })),
      total,
      limit: take,
      offset,
    };
  }

  static async getUserReels(authorId: string, viewerId?: string) {
    const reels = await prisma.reel.findMany({
      where: { author_id: authorId },
      orderBy: { created_at: 'desc' },
      include: {
        author: {
          select: {
            id: true,
            display_name: true,
            avatar_url: true,
            role: true,
            country_code: true,
            is_online: true,
          },
        },
      },
    });

    let likedIds = new Set<string>();
    let isFollowing = false;

    if (viewerId && reels.length > 0) {
      const likes = await prisma.reelLike.findMany({
        where: { user_id: viewerId, reel_id: { in: reels.map((r) => r.id) } },
        select: { reel_id: true },
      });
      likedIds = new Set(likes.map((l) => l.reel_id));

      if (viewerId !== authorId) {
        const follow = await prisma.follow.findUnique({
          where: { follower_id_following_id: { follower_id: viewerId, following_id: authorId } },
        });
        isFollowing = !!follow;
      }
    }

    return reels.map((r) => ({
      ...r,
      is_liked: likedIds.has(r.id),
      is_following_author: isFollowing,
    }));
  }

  static async createReel(
    authorId: string,
    data: {
      title: string;
      caption?: string;
      video_url: string;
      thumbnail_url?: string;
      music_name?: string;
    }
  ) {
    const reel = await prisma.reel.create({
      data: {
        author_id: authorId,
        title: data.title.trim(),
        caption: data.caption?.trim() || null,
        video_url: data.video_url.trim(),
        thumbnail_url: data.thumbnail_url?.trim() || null,
        music_name: data.music_name?.trim() || 'Original Sound',
      },
      include: {
        author: {
          select: {
            id: true,
            display_name: true,
            avatar_url: true,
            role: true,
            country_code: true,
            is_online: true,
          },
        },
      },
    });

    return {
      ...reel,
      is_liked: false,
      is_following_author: false,
    };
  }

  static async toggleLike(reelId: string, userId: string) {
    const reel = await prisma.reel.findUnique({ where: { id: reelId } });
    if (!reel) {
      throw new Error('Reel not found.');
    }

    return prisma.$transaction(async (tx) => {
      const existing = await tx.reelLike.findUnique({
        where: { reel_id_user_id: { reel_id: reelId, user_id: userId } },
      });

      let isLiked = false;
      let updatedReel;

      if (existing) {
        await tx.reelLike.delete({ where: { id: existing.id } });
        updatedReel = await tx.reel.update({
          where: { id: reelId },
          data: { likes_count: { decrement: reel.likes_count > 0 ? 1 : 0 } },
        });
        isLiked = false;
      } else {
        await tx.reelLike.create({ data: { reel_id: reelId, user_id: userId } });
        updatedReel = await tx.reel.update({
          where: { id: reelId },
          data: { likes_count: { increment: 1 } },
        });
        isLiked = true;
      }

      return {
        reel_id: reelId,
        is_liked: isLiked,
        likes_count: updatedReel.likes_count,
      };
    });
  }

  static async getComments(reelId: string) {
    return prisma.reelComment.findMany({
      where: { reel_id: reelId },
      orderBy: { created_at: 'desc' },
      take: 50,
      include: {
        user: {
          select: {
            id: true,
            display_name: true,
            avatar_url: true,
            role: true,
          },
        },
      },
    });
  }

  static async addComment(reelId: string, userId: string, content: string) {
    const reel = await prisma.reel.findUnique({ where: { id: reelId } });
    if (!reel) {
      throw new Error('Reel not found.');
    }

    return prisma.$transaction(async (tx) => {
      const comment = await tx.reelComment.create({
        data: {
          reel_id: reelId,
          user_id: userId,
          content: content.trim(),
        },
        include: {
          user: {
            select: {
              id: true,
              display_name: true,
              avatar_url: true,
              role: true,
            },
          },
        },
      });

      const updated = await tx.reel.update({
        where: { id: reelId },
        data: { comments_count: { increment: 1 } },
      });

      return { comment, comments_count: updated.comments_count };
    });
  }

  static async recordView(reelId: string) {
    const reel = await prisma.reel.findUnique({ where: { id: reelId } });
    if (!reel) {
      throw new Error('Reel not found.');
    }

    const updated = await prisma.reel.update({
      where: { id: reelId },
      data: { views_count: { increment: 1 } },
    });

    return { reel_id: reelId, views_count: updated.views_count };
  }

  static async deleteReel(reelId: string, userId: string) {
    const reel = await prisma.reel.findUnique({ where: { id: reelId } });
    if (!reel) {
      throw new Error('Reel not found.');
    }
    if (reel.author_id !== userId) {
      throw new Error('You can only delete your own reels.');
    }
    await prisma.reel.delete({ where: { id: reelId } });
    return { success: true, message: 'Reel deleted.' };
  }
}
