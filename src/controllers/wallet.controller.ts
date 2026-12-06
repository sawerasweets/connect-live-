import { Response, NextFunction } from 'express';
import { WalletService } from '../services/wallet.service';
import { AuthenticatedRequest } from '../middlewares/auth';
import { z } from 'zod';

export const verifyPurchaseSchema = z.object({
  provider: z.enum(['SANDBOX', 'GOOGLE_PLAY', 'APP_STORE', 'STRIPE', 'EASYPAISA', 'JAZZCASH']),
  package_id: z.string().uuid(),
  provider_transaction_id: z.string().min(5),
  idempotency_key: z.string().optional(),
  purchase_token: z.string().optional(),
});

export class WalletController {
  static async getBalance(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const balance = await WalletService.getBalance(req.user!.id);
      res.status(200).json({ success: true, data: balance });
    } catch (error: any) {
      next(error);
    }
  }

  static async getPackages(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const packages = await WalletService.getCoinPackages();
      res.status(200).json({ success: true, data: packages });
    } catch (error: any) {
      next(error);
    }
  }

  static async getTransactions(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 20;
      const offset = req.query.offset ? parseInt(req.query.offset as string, 10) : 0;
      const result = await WalletService.getTransactionHistory(req.user!.id, limit, offset);
      res.status(200).json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  }

  static async processPurchase(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const result = await WalletService.processPurchase({
        userId: req.user!.id,
        provider: req.body.provider,
        packageId: req.body.package_id,
        providerTransactionId: req.body.provider_transaction_id,
        idempotencyKey: req.body.idempotency_key,
        purchaseToken: req.body.purchase_token,
      });
      res.status(200).json(result);
    } catch (error: any) {
      next(error);
    }
  }

  static async claimDailyReward(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const result = await WalletService.claimDailyReward(req.user!.id);
      res.status(200).json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  }
}
