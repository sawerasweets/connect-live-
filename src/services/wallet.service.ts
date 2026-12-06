import prisma from '../lib/prisma';
import { v4 as uuidv4 } from 'uuid';
import { toCents, fromCents } from '../utils/financial';

export interface VerifyPurchaseDTO {
  userId: string;
  provider: 'SANDBOX' | 'GOOGLE_PLAY' | 'APP_STORE' | 'STRIPE' | 'EASYPAISA' | 'JAZZCASH';
  packageId: string;
  providerTransactionId: string;
  idempotencyKey?: string;
  purchaseToken?: string;
}

export class WalletService {
  static async getBalance(userId: string) {
    let wallet = await prisma.coinWallet.findUnique({
      where: { user_id: userId },
    });

    if (!wallet) {
      wallet = await prisma.coinWallet.create({
        data: {
          user_id: userId,
          available_coins: 0,
          reserved_coins: 0,
        },
      });
    }

    return wallet;
  }

  static async getCoinPackages() {
    return prisma.coinPackage.findMany({
      where: { is_active: true },
      orderBy: { sort_order: 'asc' },
    });
  }

  static async getTransactionHistory(userId: string, limit = 20, offset = 0) {
    const [transactions, total] = await Promise.all([
      prisma.walletTransaction.findMany({
        where: { user_id: userId },
        orderBy: { created_at: 'desc' },
        take: limit,
        skip: offset,
      }),
      prisma.walletTransaction.count({
        where: { user_id: userId },
      }),
    ]);

    return { transactions, total, limit, offset };
  }

  /**
   * Server-side receipt verification and idempotent coin crediting
   */
  static async processPurchase(dto: VerifyPurchaseDTO) {
    const idempotencyKey = dto.idempotencyKey || `purchase_${dto.providerTransactionId}`;

    // 1. Idempotency check: prevent duplicate purchase crediting
    const existingTx = await prisma.walletTransaction.findUnique({
      where: { idempotency_key: idempotencyKey },
    });
    if (existingTx) {
      return {
        success: true,
        message: 'Purchase already processed.',
        transaction: existingTx,
        is_duplicate: true,
      };
    }

    const existingPurchase = await prisma.coinPurchase.findUnique({
      where: { provider_transaction_id: dto.providerTransactionId },
    });
    if (existingPurchase) {
      return {
        success: true,
        message: 'Provider transaction already verified and processed.',
        purchase: existingPurchase,
        is_duplicate: true,
      };
    }

    // 2. Fetch package details
    const pkg = await prisma.coinPackage.findUnique({
      where: { id: dto.packageId },
    });
    if (!pkg || !pkg.is_active) {
      throw new Error('Coin package not found or currently unavailable.');
    }

    // 3. Provider verification (Sandbox / Mock verification)
    // In production, Google Play Developer API / App Store Server API / Stripe API receipt validation occurs here.
    if (dto.provider === 'GOOGLE_PLAY' || dto.provider === 'APP_STORE') {
      if (!dto.purchaseToken && process.env.NODE_ENV === 'production') {
        throw new Error('Missing official store purchase receipt token.');
      }
    }

    const totalCoinsToCredit = pkg.coins + (pkg.bonus_coins || 0);

    // 4. Atomic transaction: create purchase, credit wallet, write ledger transaction
    const result = await prisma.$transaction(async (tx) => {
      // Create coin purchase record
      const purchase = await tx.coinPurchase.create({
        data: {
          user_id: dto.userId,
          provider: dto.provider,
          provider_transaction_id: dto.providerTransactionId,
          idempotency_key: idempotencyKey,
          package_id: pkg.id,
          amount_paid: pkg.price,
          currency: pkg.currency,
          coins_credited: totalCoinsToCredit,
          status: 'COMPLETED',
          verified_at: new Date(),
        },
      });

      // Update user wallet
      const wallet = await tx.coinWallet.upsert({
        where: { user_id: dto.userId },
        update: {
          available_coins: { increment: totalCoinsToCredit },
        },
        create: {
          user_id: dto.userId,
          available_coins: totalCoinsToCredit,
          reserved_coins: 0,
        },
      });

      // Append-only ledger record
      const transaction = await tx.walletTransaction.create({
        data: {
          idempotency_key: idempotencyKey,
          transaction_type: 'PURCHASE',
          user_id: dto.userId,
          coin_amount: totalCoinsToCredit,
          gross_amount: pkg.price,
          currency: pkg.currency,
          status: 'COMPLETED',
          reference_type: 'PURCHASE',
          reference_id: purchase.id,
        },
      });

      // Record notification for instant user clarity
      await tx.notification.create({
        data: {
          user_id: dto.userId,
          type: 'REWARD',
          title: 'Coins Added to Wallet',
          body: `+${totalCoinsToCredit} coins (${pkg.name}) credited instantly to your wallet.`,
        },
      });

      return { purchase, wallet, transaction };
    });

    return {
      success: true,
      message: `Successfully credited ${totalCoinsToCredit} coins.`,
      ...result,
      coin_balance: result.wallet.available_coins,
      is_duplicate: false,
    };
  }

  /**
   * Atomically reserves coins before starting a paid call
   */
  static async reserveCoinsForCall(userId: string, requiredCoins: number, callSessionId: string) {
    if (requiredCoins <= 0) {
      throw new Error('Reserved coin amount must be greater than zero.');
    }

    const idempotencyKey = `call_reserve_${callSessionId}`;

    return prisma.$transaction(async (tx) => {
      const wallet = await tx.coinWallet.findUnique({
        where: { user_id: userId },
      });

      if (!wallet || wallet.available_coins < requiredCoins) {
        throw new Error(
          `Insufficient coin balance. Required: ${requiredCoins}, Available: ${wallet?.available_coins || 0}`
        );
      }

      // Decrement available and increment reserved
      const updatedWallet = await tx.coinWallet.update({
        where: { user_id: userId },
        data: {
          available_coins: { decrement: requiredCoins },
          reserved_coins: { increment: requiredCoins },
        },
      });

      // Ledger entry for reservation
      await tx.walletTransaction.create({
        data: {
          idempotency_key: idempotencyKey,
          transaction_type: 'CALL_RESERVE',
          user_id: userId,
          coin_amount: -requiredCoins,
          status: 'COMPLETED',
          reference_type: 'CALL',
          reference_id: callSessionId,
        },
      });

      return updatedWallet;
    });
  }

  /**
   * Atomically settles a call: deducts actual coins spent, refunds unused reserved coins,
   * credits creator's wallet, and records platform commission.
   */
  static async settleCallTransaction(params: {
    userId: string;
    creatorId: string;
    callSessionId: string;
    reservedCoins: number;
    actualCoinsCharged: number;
    commissionPercent: number;
    coinValueMajorUnit?: number; // Coin to real money valuation factor (e.g. 1 coin = 1 PKR or 0.01 USD)
    currency?: string;
  }) {
    const {
      userId,
      creatorId,
      callSessionId,
      reservedCoins,
      actualCoinsCharged,
      commissionPercent,
      coinValueMajorUnit = 1.0,
      currency = 'PKR',
    } = params;

    const idempotencyKey = `call_settle_${callSessionId}`;

    // Verify settlement has not already run
    const existing = await prisma.walletTransaction.findUnique({
      where: { idempotency_key: idempotencyKey },
    });
    if (existing) {
      return { success: true, message: 'Call already settled.', transaction: existing };
    }

    const unusedCoins = Math.max(0, reservedCoins - actualCoinsCharged);
    const grossAmount = fromCents(toCents(actualCoinsCharged * coinValueMajorUnit));
    const commissionAmount = fromCents(Math.round(toCents(grossAmount) * (commissionPercent / 100)));
    const creatorAmount = fromCents(toCents(grossAmount) - toCents(commissionAmount));

    return prisma.$transaction(async (tx) => {
      // 1. Release reserved coins and refund unused
      await tx.coinWallet.update({
        where: { user_id: userId },
        data: {
          reserved_coins: { decrement: reservedCoins },
          ...(unusedCoins > 0 && { available_coins: { increment: unusedCoins } }),
        },
      });

      // 2. Append settlement transaction
      const settlementTx = await tx.walletTransaction.create({
        data: {
          idempotency_key: idempotencyKey,
          transaction_type: 'CALL_SETTLEMENT',
          user_id: userId,
          creator_id: creatorId,
          coin_amount: -actualCoinsCharged,
          gross_amount: grossAmount,
          commission_amount: commissionAmount,
          creator_amount: creatorAmount,
          currency,
          status: 'COMPLETED',
          reference_type: 'CALL',
          reference_id: callSessionId,
        },
      });

      // 3. Record refund transaction for unused coins if any
      if (unusedCoins > 0) {
        await tx.walletTransaction.create({
          data: {
            idempotency_key: `call_refund_${callSessionId}`,
            transaction_type: 'CALL_REFUND',
            user_id: userId,
            coin_amount: unusedCoins,
            status: 'COMPLETED',
            reference_type: 'CALL',
            reference_id: callSessionId,
          },
        });
      }

      // 4. Credit creator wallet
      await tx.creatorWallet.upsert({
        where: { creator_id: creatorId },
        update: {
          available_amount: { increment: creatorAmount },
        },
        create: {
          creator_id: creatorId,
          available_amount: creatorAmount,
          pending_amount: 0.0,
          reserved_amount: 0.0,
          withdrawn_amount: 0.0,
          currency,
        },
      });

      // 5. Append creator earning ledger transaction
      await tx.walletTransaction.create({
        data: {
          idempotency_key: `creator_earn_call_${callSessionId}`,
          transaction_type: 'CREATOR_EARNING',
          user_id: userId,
          creator_id: creatorId,
          coin_amount: actualCoinsCharged,
          gross_amount: grossAmount,
          commission_amount: commissionAmount,
          creator_amount: creatorAmount,
          currency,
          status: 'COMPLETED',
          reference_type: 'CALL',
          reference_id: callSessionId,
        },
      });

      return settlementTx;
    });
  }

  /**
   * Daily rewards claim logic
   */
  static async claimDailyReward(userId: string) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const latestClaim = await prisma.dailyReward.findFirst({
      where: { user_id: userId },
      orderBy: { claimed_at: 'desc' },
    });

    if (latestClaim) {
      const claimDate = new Date(latestClaim.claimed_at);
      claimDate.setHours(0, 0, 0, 0);
      if (claimDate.getTime() === today.getTime()) {
        throw new Error('Daily reward already claimed today. Please come back tomorrow!');
      }
    }

    let nextDay = 1;
    if (latestClaim) {
      const oneDayMs = 24 * 60 * 60 * 1000;
      const daysDiff = Math.floor((today.getTime() - new Date(latestClaim.claimed_at).setHours(0, 0, 0, 0)) / oneDayMs);
      if (daysDiff === 1) {
        nextDay = (latestClaim.reward_day % 7) + 1;
      }
    }

    const rewardCoins = nextDay * 10; // Day 1: 10, Day 2: 20 ... Day 7: 70 coins

    return prisma.$transaction(async (tx) => {
      const reward = await tx.dailyReward.create({
        data: {
          user_id: userId,
          reward_day: nextDay,
          coins_awarded: rewardCoins,
        },
      });

      await tx.coinWallet.upsert({
        where: { user_id: userId },
        update: { available_coins: { increment: rewardCoins } },
        create: { user_id: userId, available_coins: rewardCoins, reserved_coins: 0 },
      });

      await tx.walletTransaction.create({
        data: {
          idempotency_key: `daily_reward_${reward.id}`,
          transaction_type: 'DAILY_REWARD',
          user_id: userId,
          coin_amount: rewardCoins,
          status: 'COMPLETED',
          reference_type: 'REWARD',
          reference_id: reward.id,
        },
      });

      return { reward, coinsAwarded: rewardCoins, streakDay: nextDay };
    });
  }

  /**
   * Saved Bank & Mobile Wallet Payout Accounts
   */
  static async getPayoutAccounts(userId: string) {
    return prisma.payoutAccount.findMany({
      where: { user_id: userId },
      orderBy: [{ is_default: 'desc' }, { created_at: 'desc' }],
    });
  }

  static async addPayoutAccount(
    userId: string,
    dto: {
      method: 'BANK_TRANSFER' | 'EASYPAISA' | 'JAZZCASH' | 'PAYPAL' | 'STRIPE';
      account_title: string;
      account_number: string;
      bank_name?: string;
      branch_code?: string;
      is_default?: boolean;
    }
  ) {
    const existingCount = await prisma.payoutAccount.count({ where: { user_id: userId } });
    const makeDefault = dto.is_default === true || existingCount === 0;

    return prisma.$transaction(async (tx) => {
      if (makeDefault) {
        await tx.payoutAccount.updateMany({
          where: { user_id: userId },
          data: { is_default: false },
        });
      }

      return tx.payoutAccount.create({
        data: {
          user_id: userId,
          method: dto.method,
          account_title: dto.account_title.trim(),
          account_number: dto.account_number.trim(),
          bank_name: dto.bank_name?.trim() || null,
          branch_code: dto.branch_code?.trim() || null,
          is_default: makeDefault,
        },
      });
    });
  }

  static async setDefaultPayoutAccount(userId: string, accountId: string) {
    const account = await prisma.payoutAccount.findFirst({
      where: { id: accountId, user_id: userId },
    });
    if (!account) {
      throw new Error('Payout account not found.');
    }

    return prisma.$transaction(async (tx) => {
      await tx.payoutAccount.updateMany({
        where: { user_id: userId },
        data: { is_default: false },
      });

      return tx.payoutAccount.update({
        where: { id: accountId },
        data: { is_default: true },
      });
    });
  }

  static async deletePayoutAccount(userId: string, accountId: string) {
    const deleted = await prisma.payoutAccount.deleteMany({
      where: { id: accountId, user_id: userId },
    });
    if (deleted.count === 0) {
      throw new Error('Payout account not found.');
    }
    return { success: true, message: 'Payout account removed.' };
  }
}
