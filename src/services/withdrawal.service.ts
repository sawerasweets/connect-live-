import prisma from '../lib/prisma';
import { v4 as uuidv4 } from 'uuid';
import { toCents, fromCents } from '../utils/financial';
import { config } from '../config';

export interface CreateWithdrawalDTO {
  creatorId: string;
  amount: number;
  currency?: string;
  payoutMethod: 'BANK_TRANSFER' | 'EASYPAISA' | 'JAZZCASH' | 'PAYPAL' | 'STRIPE';
  payoutDetails: {
    accountTitle: string;
    accountNumber: string;
    bankName?: string;
    branchCode?: string;
  };
}

export class WithdrawalService {
  /**
   * Submits a withdrawal request with atomic balance reservation
   */
  static async requestWithdrawal(dto: CreateWithdrawalDTO) {
    const creator = await prisma.user.findUnique({
      where: { id: dto.creatorId },
      include: { creator_profile: true, creator_wallet: true },
    });

    if (!creator) {
      throw new Error('Creator not found.');
    }

    // Check creator status & identity verification
    if (!creator.creator_profile || creator.creator_profile.creator_status !== 'APPROVED') {
      throw new Error('Creator account is not approved for monetization.');
    }

    if (creator.creator_profile.verification_status !== 'VERIFIED') {
      throw new Error('Identity verification required before submitting a withdrawal request.');
    }

    // Fetch minimum withdrawal limit from app_settings
    const minSettingKey = dto.currency === 'USD' ? 'MIN_WITHDRAWAL_USD' : 'MIN_WITHDRAWAL_PKR';
    const minSetting = await prisma.appSetting.findUnique({ where: { setting_key: minSettingKey } });
    const minAmount = minSetting
      ? parseFloat(minSetting.setting_value)
      : (dto.currency === 'USD' ? config.platform.defaultMinWithdrawalUSD : config.platform.defaultMinWithdrawalPKR);

    if (dto.amount < minAmount) {
      throw new Error(
        `Withdrawal amount must be at least ${minAmount} ${dto.currency || config.platform.defaultCurrency}.`
      );
    }

    const sanitizedDetails = JSON.stringify({
      accountTitle: dto.payoutDetails.accountTitle.trim(),
      accountNumber: dto.payoutDetails.accountNumber.trim(),
      bankName: dto.payoutDetails.bankName?.trim() || null,
      branchCode: dto.payoutDetails.branchCode?.trim() || null,
    });

    // Execute atomic reservation
    return prisma.$transaction(async (tx) => {
      // 1. Re-query wallet inside transaction lock to prevent race conditions
      const currentWallet = await tx.creatorWallet.findUnique({
        where: { creator_id: dto.creatorId },
      });

      if (!currentWallet || currentWallet.available_amount < dto.amount) {
        throw new Error(
          `Insufficient available earnings. Available: ${currentWallet?.available_amount || 0}, Requested: ${dto.amount}`
        );
      }

      // 2. Check for pending withdrawal requests inside transaction
      const pendingWithdrawal = await tx.withdrawalRequest.findFirst({
        where: {
          creator_id: dto.creatorId,
          status: { in: ['PENDING', 'UNDER_REVIEW', 'PROCESSING'] },
        },
      });

      if (pendingWithdrawal) {
        throw new Error('You already have a pending withdrawal request under review.');
      }

      // 3. Reserve amount in creator wallet
      await tx.creatorWallet.update({
        where: { creator_id: dto.creatorId },
        data: {
          available_amount: { decrement: dto.amount },
          reserved_amount: { increment: dto.amount },
        },
      });

      // 4. Create withdrawal request
      const request = await tx.withdrawalRequest.create({
        data: {
          creator_id: dto.creatorId,
          amount: dto.amount,
          currency: dto.currency || config.platform.defaultCurrency,
          payout_method: dto.payoutMethod,
          payout_details: sanitizedDetails,
          status: 'PENDING',
        },
      });

      // 3. Ledger record for withdrawal reservation
      await tx.walletTransaction.create({
        data: {
          idempotency_key: `withdraw_reserve_${request.id}`,
          transaction_type: 'WITHDRAWAL_RESERVE',
          creator_id: dto.creatorId,
          gross_amount: dto.amount,
          creator_amount: -dto.amount,
          currency: dto.currency || config.platform.defaultCurrency,
          status: 'COMPLETED',
          reference_type: 'WITHDRAWAL',
          reference_id: request.id,
        },
      });

      return request;
    });
  }

  /**
   * Process withdrawal review by administrator
   */
  static async reviewWithdrawal(
    adminId: string,
    requestId: string,
    action: 'APPROVE' | 'REJECT' | 'MARK_PAID',
    reason?: string
  ) {
    const request = await prisma.withdrawalRequest.findUnique({
      where: { id: requestId },
      include: { creator: true },
    });

    if (!request) {
      throw new Error('Withdrawal request not found.');
    }

    if (request.status === 'PAID') {
      throw new Error('Withdrawal has already been marked as PAID.');
    }

    if (request.status === 'REJECTED' || request.status === 'CANCELLED') {
      throw new Error(`Withdrawal is already in terminal state: ${request.status}.`);
    }

    if (action === 'REJECT') {
      // Release reserved balance back to available
      return prisma.$transaction(async (tx) => {
        await tx.creatorWallet.update({
          where: { creator_id: request.creator_id },
          data: {
            reserved_amount: { decrement: request.amount },
            available_amount: { increment: request.amount },
          },
        });

        const updated = await tx.withdrawalRequest.update({
          where: { id: requestId },
          data: {
            status: 'REJECTED',
            rejection_reason: reason || 'Rejected by administration review.',
            reviewed_at: new Date(),
            reviewed_by: adminId,
          },
        });

        // Ledger refund
        await tx.walletTransaction.create({
          data: {
            idempotency_key: `withdraw_refund_${requestId}`,
            transaction_type: 'WITHDRAWAL_REFUND',
            creator_id: request.creator_id,
            creator_amount: request.amount,
            currency: request.currency,
            status: 'COMPLETED',
            reference_type: 'WITHDRAWAL',
            reference_id: requestId,
          },
        });

        return updated;
      });
    }

    if (action === 'MARK_PAID') {
      // Finalize payout: decrement reserved, increment withdrawn
      const providerRef = `payout_tx_${uuidv4()}`;

      return prisma.$transaction(async (tx) => {
        await tx.creatorWallet.update({
          where: { creator_id: request.creator_id },
          data: {
            reserved_amount: { decrement: request.amount },
            withdrawn_amount: { increment: request.amount },
          },
        });

        const updated = await tx.withdrawalRequest.update({
          where: { id: requestId },
          data: {
            status: 'PAID',
            provider_reference: providerRef,
            reviewed_at: new Date(),
            reviewed_by: adminId,
            paid_at: new Date(),
          },
        });

        // Ledger paid transaction
        await tx.walletTransaction.create({
          data: {
            idempotency_key: `withdraw_paid_${requestId}`,
            transaction_type: 'WITHDRAWAL_PAID',
            creator_id: request.creator_id,
            gross_amount: request.amount,
            creator_amount: request.amount,
            currency: request.currency,
            status: 'COMPLETED',
            reference_type: 'WITHDRAWAL',
            reference_id: requestId,
          },
        });

        return updated;
      });
    }

    // Default action: APPROVE (moves to APPROVED / PROCESSING)
    return prisma.withdrawalRequest.update({
      where: { id: requestId },
      data: {
        status: 'PROCESSING',
        reviewed_at: new Date(),
        reviewed_by: adminId,
      },
    });
  }

  static async getWithdrawals(creatorId: string) {
    return prisma.withdrawalRequest.findMany({
      where: { creator_id: creatorId },
      orderBy: { requested_at: 'desc' },
    });
  }
}
