import prisma from '../lib/prisma';
import { v4 as uuidv4 } from 'uuid';
import { WalletService } from './wallet.service';
import { calculateCallCharge } from '../utils/financial';
import { config } from '../config';

export class CallService {
  /**
   * Checks eligibility for a free 15-second call
   * Anti-abuse: Limits free calls between the same user and creator to 1 per 24 hours
   */
  static async checkFreeCallEligibility(callerId: string, creatorId: string) {
    if (callerId === creatorId) {
      return { eligible: false, reason: 'Cannot call yourself.' };
    }

    const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const recentFreeCall = await prisma.freeCallRecord.findFirst({
      where: {
        caller_id: callerId,
        creator_id: creatorId,
        session_date: { gte: twentyFourHoursAgo },
      },
    });

    if (recentFreeCall) {
      return {
        eligible: false,
        reason: 'Free call limit reached for this creator. Only 1 free 15-second call permitted per 24 hours.',
      };
    }

    return { eligible: true, maxSeconds: config.platform.defaultFreeCallSeconds };
  }

  /**
   * Initiates a call session (FREE or PAID)
   */
  static async initiateCall(callerId: string, creatorId: string, callType: 'FREE' | 'PAID') {
    if (callerId === creatorId) {
      throw new Error('Cannot call yourself.');
    }

    // Verify creator exists and has active profile
    const creator = await prisma.user.findUnique({
      where: { id: creatorId },
      include: { creator_profile: true, creator_rate: true },
    });

    if (!creator) {
      throw new Error('Creator not found.');
    }

    // Check if either party blocked the other
    const block = await prisma.block.findFirst({
      where: {
        OR: [
          { blocker_id: callerId, blocked_id: creatorId },
          { blocker_id: creatorId, blocked_id: callerId },
        ],
      },
    });
    if (block) {
      throw new Error('Call cannot be placed due to privacy/blocking settings.');
    }

    // Get current platform commission setting
    const commissionSetting = await prisma.appSetting.findUnique({
      where: { setting_key: 'PLATFORM_COMMISSION_PERCENT' },
    });
    const commissionPercent = commissionSetting
      ? parseFloat(commissionSetting.setting_value)
      : config.platform.defaultCommissionPercent;

    const rateSnapshot = creator.creator_rate?.video_coins_per_minute || 60;
    const providerSessionId = `session_${uuidv4()}`;

    if (callType === 'FREE') {
      const eligibility = await this.checkFreeCallEligibility(callerId, creatorId);
      if (!eligibility.eligible) {
        throw new Error(eligibility.reason || 'Not eligible for a free call.');
      }

      const session = await prisma.videoSession.create({
        data: {
          caller_id: callerId,
          creator_id: creatorId,
          provider_session_id: providerSessionId,
          call_type: 'FREE',
          rate_snapshot: 0,
          commission_snapshot: commissionPercent / 100,
          status: 'REQUESTED',
        },
      });

      return { session, callType: 'FREE', maxDurationSeconds: config.platform.defaultFreeCallSeconds };
    }

    // For PAID calls:
    // User must have at least 1 minute's worth of coins available
    const requiredCoins = rateSnapshot; // Reserve 1 minute upfront
    const wallet = await prisma.coinWallet.findUnique({
      where: { user_id: callerId },
    });

    if (!wallet || wallet.available_coins < requiredCoins) {
      throw new Error(
        `Insufficient coin balance. You need at least ${requiredCoins} coins to initiate this video call. Current balance: ${wallet?.available_coins || 0}`
      );
    }

    // Atomically reserve the coins
    const session = await prisma.videoSession.create({
      data: {
        caller_id: callerId,
        creator_id: creatorId,
        provider_session_id: providerSessionId,
        call_type: 'PAID',
        rate_snapshot: rateSnapshot,
        commission_snapshot: commissionPercent / 100,
        status: 'REQUESTED',
      },
    });

    await WalletService.reserveCoinsForCall(callerId, requiredCoins, session.id);

    return {
      session,
      callType: 'PAID',
      rateSnapshot,
      reservedCoins: requiredCoins,
    };
  }

  /**
   * Accepts call and marks started_at timestamp
   */
  static async acceptCall(sessionId: string, creatorId: string) {
    const session = await prisma.videoSession.findUnique({
      where: { id: sessionId },
    });

    if (!session) {
      throw new Error('Call session not found.');
    }

    if (session.creator_id !== creatorId) {
      throw new Error('Unauthorized to accept this call.');
    }

    if (session.status !== 'REQUESTED') {
      throw new Error(`Call session is no longer available (current status: ${session.status}).`);
    }

    const updated = await prisma.videoSession.update({
      where: { id: sessionId },
      data: {
        status: 'ACTIVE',
        started_at: new Date(),
      },
    });

    return updated;
  }

  /**
   * Rejects call and releases any reserved coins
   */
  static async rejectCall(sessionId: string, userId: string, reason = 'REJECTED') {
    const session = await prisma.videoSession.findUnique({
      where: { id: sessionId },
    });

    if (!session) {
      throw new Error('Call session not found.');
    }

    if (session.caller_id !== userId && session.creator_id !== userId) {
      throw new Error('Unauthorized to reject this call.');
    }

    if (session.status === 'COMPLETED' || session.status === 'REJECTED') {
      return session;
    }

    const updated = await prisma.videoSession.update({
      where: { id: sessionId },
      data: {
        status: 'REJECTED',
        termination_reason: reason,
        ended_at: new Date(),
      },
    });

    // If it was a paid call with reserved coins, refund the reserved coins
    if (session.call_type === 'PAID') {
      await WalletService.settleCallTransaction({
        userId: session.caller_id,
        creatorId: session.creator_id,
        callSessionId: session.id,
        reservedCoins: session.rate_snapshot, // refund reserved amount
        actualCoinsCharged: 0,
        commissionPercent: session.commission_snapshot * 100,
      });
    }

    return updated;
  }

  /**
   * Ends call and calculates verified duration & settlement on backend
   */
  static async endCall(sessionId: string, terminationReason = 'USER_HANGUP') {
    const session = await prisma.videoSession.findUnique({
      where: { id: sessionId },
    });

    if (!session) {
      throw new Error('Call session not found.');
    }

    if (session.status === 'COMPLETED') {
      return session;
    }

    const endedAt = new Date();
    const startedAt = session.started_at || endedAt;
    let verifiedDuration = Math.max(0, Math.floor((endedAt.getTime() - startedAt.getTime()) / 1000));

    // Handle FREE call termination and anti-abuse recording
    if (session.call_type === 'FREE') {
      const maxFreeSeconds = config.platform.defaultFreeCallSeconds;
      if (verifiedDuration > maxFreeSeconds) {
        verifiedDuration = maxFreeSeconds;
      }

      await prisma.freeCallRecord.create({
        data: {
          caller_id: session.caller_id,
          creator_id: session.creator_id,
          duration_seconds: verifiedDuration,
        },
      });

      const updated = await prisma.videoSession.update({
        where: { id: sessionId },
        data: {
          status: 'COMPLETED',
          ended_at: endedAt,
          verified_duration_seconds: verifiedDuration,
          coin_charge: 0,
          termination_reason: terminationReason,
        },
      });

      return updated;
    }

    // Handle PAID call settlement
    const { coinCharge } = calculateCallCharge(verifiedDuration, session.rate_snapshot);
    const reservedCoins = session.rate_snapshot; // 1-minute initial reserve

    // In case the call lasted longer than 1 minute, handle the total charge
    await WalletService.settleCallTransaction({
      userId: session.caller_id,
      creatorId: session.creator_id,
      callSessionId: session.id,
      reservedCoins,
      actualCoinsCharged: coinCharge,
      commissionPercent: session.commission_snapshot * 100,
      currency: config.platform.defaultCurrency,
    });

    const updated = await prisma.videoSession.update({
      where: { id: sessionId },
      data: {
        status: 'COMPLETED',
        ended_at: endedAt,
        verified_duration_seconds: verifiedDuration,
        coin_charge: coinCharge,
        termination_reason: terminationReason,
      },
    });

    return updated;
  }

  static async getCallHistory(userId: string, limit = 20, offset = 0) {
    return prisma.videoSession.findMany({
      where: {
        OR: [{ caller_id: userId }, { creator_id: userId }],
      },
      include: {
        caller: { select: { id: true, display_name: true, avatar_url: true } },
        creator: { select: { id: true, display_name: true, avatar_url: true } },
      },
      orderBy: { created_at: 'desc' },
      take: limit,
      skip: offset,
    });
  }
}
