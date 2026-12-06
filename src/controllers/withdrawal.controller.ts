import { Response, NextFunction } from 'express';
import { WithdrawalService } from '../services/withdrawal.service';
import { AuthenticatedRequest } from '../middlewares/auth';
import { z } from 'zod';

export const createWithdrawalSchema = z.object({
  amount: z.number().positive(),
  currency: z.string().length(3).optional(),
  payout_method: z.enum(['BANK_TRANSFER', 'EASYPAISA', 'JAZZCASH', 'PAYPAL', 'STRIPE']),
  payout_details: z.object({
    accountTitle: z.string().min(2),
    accountNumber: z.string().min(4),
    bankName: z.string().optional(),
    branchCode: z.string().optional(),
  }),
});

export const reviewWithdrawalSchema = z.object({
  action: z.enum(['APPROVE', 'REJECT', 'MARK_PAID']),
  reason: z.string().optional(),
});

export class WithdrawalController {
  static async requestWithdrawal(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const result = await WithdrawalService.requestWithdrawal({
        creatorId: req.user!.id,
        amount: req.body.amount,
        currency: req.body.currency,
        payoutMethod: req.body.payout_method,
        payoutDetails: req.body.payout_details,
      });
      res.status(201).json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  }

  static async getWithdrawals(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const list = await WithdrawalService.getWithdrawals(req.user!.id);
      res.status(200).json({ success: true, data: list });
    } catch (error: any) {
      next(error);
    }
  }

  static async reviewWithdrawal(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const requestId = req.params.requestId as string;
      const result = await WithdrawalService.reviewWithdrawal(
        req.user!.id,
        requestId,
        req.body.action,
        req.body.reason
      );
      res.status(200).json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  }
}
