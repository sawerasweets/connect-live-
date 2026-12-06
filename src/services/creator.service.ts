import prisma from '../lib/prisma';
import { config } from '../config';

export class CreatorService {
  static async applyForCreator(userId: string, data: { category?: string; id_document_url?: string }) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { creator_profile: true },
    });

    if (!user) {
      throw new Error('User not found.');
    }

    if (user.creator_profile && user.creator_profile.creator_status === 'APPROVED') {
      throw new Error('User is already an approved creator.');
    }

    return prisma.$transaction(async (tx) => {
      // Update or create creator profile
      const profile = await tx.creatorProfile.upsert({
        where: { user_id: userId },
        update: {
          creator_status: 'PENDING',
          verification_status: 'PENDING',
          category: data.category || 'General',
          id_document_url: data.id_document_url || null,
        },
        create: {
          user_id: userId,
          creator_status: 'PENDING',
          verification_status: 'PENDING',
          monetization_enabled: false,
          category: data.category || 'General',
          id_document_url: data.id_document_url || null,
        },
      });

      // Ensure rates exist
      await tx.creatorRate.upsert({
        where: { creator_id: userId },
        update: {},
        create: {
          creator_id: userId,
          video_coins_per_minute: 60,
          message_coins: 5,
        },
      });

      // Ensure creator wallet exists
      await tx.creatorWallet.upsert({
        where: { creator_id: userId },
        update: {},
        create: {
          creator_id: userId,
          pending_amount: 0.0,
          available_amount: 0.0,
          reserved_amount: 0.0,
          withdrawn_amount: 0.0,
          currency: config.platform.defaultCurrency,
        },
      });

      return profile;
    });
  }

  static async updateRates(creatorId: string, rates: { videoCoinsPerMinute?: number; messageCoins?: number }) {
    // Fetch system limits from app_settings
    const minCallRateSetting = await prisma.appSetting.findUnique({ where: { setting_key: 'MIN_CALL_RATE_COINS' } });
    const maxCallRateSetting = await prisma.appSetting.findUnique({ where: { setting_key: 'MAX_CALL_RATE_COINS' } });
    const minMsgRateSetting = await prisma.appSetting.findUnique({ where: { setting_key: 'MIN_MESSAGE_RATE_COINS' } });
    const maxMsgRateSetting = await prisma.appSetting.findUnique({ where: { setting_key: 'MAX_MESSAGE_RATE_COINS' } });

    const minCallRate = minCallRateSetting ? parseInt(minCallRateSetting.setting_value, 10) : config.platform.minCallRateCoins;
    const maxCallRate = maxCallRateSetting ? parseInt(maxCallRateSetting.setting_value, 10) : config.platform.maxCallRateCoins;
    const minMsgRate = minMsgRateSetting ? parseInt(minMsgRateSetting.setting_value, 10) : config.platform.minMessageRateCoins;
    const maxMsgRate = maxMsgRateSetting ? parseInt(maxMsgRateSetting.setting_value, 10) : config.platform.maxMessageRateCoins;

    if (rates.videoCoinsPerMinute !== undefined) {
      if (rates.videoCoinsPerMinute < minCallRate || rates.videoCoinsPerMinute > maxCallRate) {
        throw new Error(`Video call rate must be between ${minCallRate} and ${maxCallRate} coins/minute.`);
      }
    }

    if (rates.messageCoins !== undefined) {
      if (rates.messageCoins < minMsgRate || rates.messageCoins > maxMsgRate) {
        throw new Error(`Message rate must be between ${minMsgRate} and ${maxMsgRate} coins.`);
      }
    }

    const updated = await prisma.creatorRate.upsert({
      where: { creator_id: creatorId },
      update: {
        ...(rates.videoCoinsPerMinute !== undefined && { video_coins_per_minute: rates.videoCoinsPerMinute }),
        ...(rates.messageCoins !== undefined && { message_coins: rates.messageCoins }),
      },
      create: {
        creator_id: creatorId,
        video_coins_per_minute: rates.videoCoinsPerMinute || 60,
        message_coins: rates.messageCoins || 5,
      },
    });

    return updated;
  }

  static async getEarnings(creatorId: string) {
    const [wallet, transactions, callStats, messageStats] = await Promise.all([
      prisma.creatorWallet.findUnique({
        where: { creator_id: creatorId },
      }),
      prisma.walletTransaction.findMany({
        where: {
          creator_id: creatorId,
          transaction_type: { in: ['CREATOR_EARNING', 'WITHDRAWAL_PAID', 'WITHDRAWAL_RESERVE'] },
        },
        orderBy: { created_at: 'desc' },
        take: 30,
      }),
      prisma.walletTransaction.aggregate({
        where: {
          creator_id: creatorId,
          reference_type: 'CALL',
          transaction_type: 'CREATOR_EARNING',
        },
        _sum: {
          creator_amount: true,
          commission_amount: true,
          gross_amount: true,
        },
      }),
      prisma.walletTransaction.aggregate({
        where: {
          creator_id: creatorId,
          reference_type: 'MESSAGE',
          transaction_type: 'CREATOR_EARNING',
        },
        _sum: {
          creator_amount: true,
          commission_amount: true,
          gross_amount: true,
        },
      }),
    ]);

    const callEarnings = callStats._sum.creator_amount || 0;
    const messageEarnings = messageStats._sum.creator_amount || 0;
    const totalCommission = (callStats._sum.commission_amount || 0) + (messageStats._sum.commission_amount || 0);
    const lifetimeEarnings = (wallet?.available_amount || 0) + (wallet?.withdrawn_amount || 0) + (wallet?.reserved_amount || 0);

    return {
      wallet: wallet || {
        available_amount: 0,
        pending_amount: 0,
        reserved_amount: 0,
        withdrawn_amount: 0,
        currency: 'PKR',
      },
      summary: {
        lifetime_earnings: Number(lifetimeEarnings.toFixed(2)),
        call_earnings: Number(callEarnings.toFixed(2)),
        message_earnings: Number(messageEarnings.toFixed(2)),
        total_commission_deducted: Number(totalCommission.toFixed(2)),
      },
      recent_transactions: transactions,
    };
  }
}
