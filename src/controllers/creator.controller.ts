import { Response, NextFunction } from 'express';
import { CreatorService } from '../services/creator.service';
import { AuthenticatedRequest } from '../middlewares/auth';
import { z } from 'zod';

export const applyCreatorSchema = z.object({
  category: z.string().min(2).max(50).optional(),
  id_document_url: z.string().url().optional(),
});

export const updateRatesSchema = z.object({
  video_coins_per_minute: z.number().int().min(1).optional(),
  message_coins: z.number().int().min(0).optional(),
});

export class CreatorController {
  static async apply(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const result = await CreatorService.applyForCreator(req.user!.id, req.body);
      res.status(200).json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  }

  static async updateRates(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const rates = {
        videoCoinsPerMinute: req.body.video_coins_per_minute,
        messageCoins: req.body.message_coins,
      };
      const result = await CreatorService.updateRates(req.user!.id, rates);
      res.status(200).json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  }

  static async getEarnings(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const earnings = await CreatorService.getEarnings(req.user!.id);
      res.status(200).json({ success: true, data: earnings });
    } catch (error: any) {
      next(error);
    }
  }
}
