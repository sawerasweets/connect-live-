import prisma from '../lib/prisma';
import { v4 as uuidv4 } from 'uuid';
import { config } from '../config';
import { toCents, fromCents } from '../utils/financial';

export class LiveService {
  static async getGiftCatalog() {
    return prisma.giftItem.findMany({
      where: { is_active: true },
      orderBy: { sort_order: 'asc' },
    });
  }

  static async getActiveStreams() {
    return prisma.liveStream.findMany({
      where: { status: 'LIVE' },
      orderBy: [{ viewer_count: 'desc' }, { started_at: 'desc' }],
      include: {
        host: {
          select: {
            id: true,
            display_name: true,
            avatar_url: true,
            role: true,
            country_code: true,
            is_online: true,
            creator_profile: {
              select: {
                category: true,
                followers_count: true,
                rating: true,
              },
            },
          },
        },
      },
    });
  }

  static async getStreamById(streamId: string) {
    const stream = await prisma.liveStream.findUnique({
      where: { id: streamId },
      include: {
        host: {
          select: {
            id: true,
            display_name: true,
            avatar_url: true,
            role: true,
            country_code: true,
            is_online: true,
            creator_profile: {
              select: {
                category: true,
                followers_count: true,
                rating: true,
              },
            },
          },
        },
        gifts: {
          orderBy: { created_at: 'desc' },
          take: 25,
          include: {
            sender: {
              select: { id: true, display_name: true, avatar_url: true },
            },
          },
        },
      },
    });

    if (!stream) {
      throw new Error('Live stream not found.');
    }

    return stream;
  }

  static async startStream(hostId: string, title: string, category?: string) {
    // End any previous active streams hosted by this user
    await prisma.liveStream.updateMany({
      where: { host_id: hostId, status: 'LIVE' },
      data: { status: 'ENDED', ended_at: new Date() },
    });

    return prisma.liveStream.create({
      data: {
        host_id: hostId,
        title: title.trim(),
        category: category?.trim() || 'Chat & Chill',
        status: 'LIVE',
        viewer_count: 1,
        total_gifts_coins: 0,
      },
      include: {
        host: {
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
  }

  static async endStream(streamId: string, hostId: string) {
    const stream = await prisma.liveStream.findUnique({ where: { id: streamId } });
    if (!stream) {
      throw new Error('Live stream not found.');
    }
    if (stream.host_id !== hostId) {
      throw new Error('Only the host can end this live stream.');
    }

    return prisma.liveStream.update({
      where: { id: streamId },
      data: {
        status: 'ENDED',
        ended_at: new Date(),
      },
    });
  }

  static async updateViewerCount(streamId: string, viewerCount: number) {
    return prisma.liveStream.updateMany({
      where: { id: streamId, status: 'LIVE' },
      data: { viewer_count: Math.max(0, viewerCount) },
    });
  }

  static async sendGift(params: {
    streamId: string;
    senderId: string;
    giftId: string;
    quantity?: number;
  }) {
    const quantity = Math.min(Math.max(params.quantity || 1, 1), 99);

    const [stream, gift, sender, commissionSetting, valuationSetting] = await Promise.all([
      prisma.liveStream.findUnique({ where: { id: params.streamId } }),
      prisma.giftItem.findUnique({ where: { id: params.giftId } }),
      prisma.user.findUnique({
        where: { id: params.senderId },
        select: { id: true, display_name: true, avatar_url: true },
      }),
      prisma.appSetting.findUnique({ where: { setting_key: 'PLATFORM_COMMISSION_PERCENT' } }),
      prisma.appSetting.findUnique({ where: { setting_key: 'COIN_VALUATION_PKR' } }),
    ]);

    if (!stream || stream.status !== 'LIVE') {
      throw new Error('This live stream is no longer active.');
    }
    if (!gift || !gift.is_active) {
      throw new Error('Selected gift item is not available.');
    }
    if (!sender) {
      throw new Error('Sender account not found.');
    }
    if (stream.host_id === params.senderId) {
      throw new Error('You cannot send gifts to your own live stream.');
    }

    const totalCoins = gift.coin_cost * quantity;
    const commissionPercent = commissionSetting
      ? parseFloat(commissionSetting.setting_value)
      : config.platform.defaultCommissionPercent;
    const coinValuation = valuationSetting ? parseFloat(valuationSetting.setting_value) : 1.0;

    const grossAmount = fromCents(toCents(totalCoins * coinValuation));
    const commissionAmount = fromCents(Math.round(toCents(grossAmount) * (commissionPercent / 100)));
    const creatorAmount = fromCents(toCents(grossAmount) - toCents(commissionAmount));

    const result = await prisma.$transaction(async (tx) => {
      const wallet = await tx.coinWallet.findUnique({ where: { user_id: params.senderId } });
      if (!wallet || wallet.available_coins < totalCoins) {
        throw new Error(
          `Insufficient coin balance. Need ${totalCoins} coins, available: ${wallet?.available_coins || 0}`
        );
      }

      const updatedSenderWallet = await tx.coinWallet.update({
        where: { user_id: params.senderId },
        data: { available_coins: { decrement: totalCoins } },
      });

      const liveGift = await tx.liveGift.create({
        data: {
          stream_id: stream.id,
          sender_id: params.senderId,
          host_id: stream.host_id,
          gift_id: gift.id,
          gift_name: gift.name,
          gift_emoji: gift.emoji,
          coin_amount: totalCoins,
          quantity,
        },
      });

      const updatedStream = await tx.liveStream.update({
        where: { id: stream.id },
        data: { total_gifts_coins: { increment: totalCoins } },
      });

      // Ledger entry for sender
      await tx.walletTransaction.create({
        data: {
          idempotency_key: `gift_send_${liveGift.id}_${uuidv4()}`,
          transaction_type: 'LIVE_GIFT_SENT',
          user_id: params.senderId,
          creator_id: stream.host_id,
          coin_amount: -totalCoins,
          gross_amount: grossAmount,
          currency: config.platform.defaultCurrency,
          status: 'COMPLETED',
          reference_type: 'LIVE_GIFT',
          reference_id: liveGift.id,
        },
      });

      // Ledger entry for host earnings
      await tx.walletTransaction.create({
        data: {
          idempotency_key: `gift_earn_${liveGift.id}_${uuidv4()}`,
          transaction_type: 'CREATOR_EARNING',
          user_id: params.senderId,
          creator_id: stream.host_id,
          coin_amount: totalCoins,
          gross_amount: grossAmount,
          commission_amount: commissionAmount,
          creator_amount: creatorAmount,
          currency: config.platform.defaultCurrency,
          status: 'COMPLETED',
          reference_type: 'LIVE_GIFT',
          reference_id: liveGift.id,
        },
      });

      // Credit host creator wallet
      await tx.creatorWallet.upsert({
        where: { creator_id: stream.host_id },
        update: { available_amount: { increment: creatorAmount } },
        create: {
          creator_id: stream.host_id,
          available_amount: creatorAmount,
          pending_amount: 0.0,
          reserved_amount: 0.0,
          withdrawn_amount: 0.0,
          currency: config.platform.defaultCurrency,
        },
      });

      return {
        live_gift: liveGift,
        gift_item: gift,
        sender,
        total_gifts_coins: updatedStream.total_gifts_coins,
        sender_available_coins: updatedSenderWallet.available_coins,
        creator_amount_credited: creatorAmount,
      };
    });

    return result;
  }
}
