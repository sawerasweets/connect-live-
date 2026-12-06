import { Response, NextFunction } from 'express';
import { EngagementService } from '../services/engagement.service';
import { AuthenticatedRequest } from '../middlewares/auth';
import { z } from 'zod';

export const playGameSchema = z.object({
  game_type: z.enum(['SPIN_WHEEL', 'TREASURE_CHEST', 'DICE_ROLL']),
  bet_coins: z.number().int().min(10).max(100).optional(),
  choice: z.string().max(20).optional(),
});

export class EngagementController {
  static async getTasks(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const tasks = await EngagementService.getTasksStatus(req.user!.id);
      res.status(200).json({ success: true, data: tasks });
    } catch (error: any) {
      next(error);
    }
  }

  static async claimTask(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const taskKey = req.params.taskKey as string;
      const result = await EngagementService.claimTaskReward(req.user!.id, taskKey);
      res.status(200).json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  }

  static async playGame(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const result = await EngagementService.playGame({
        userId: req.user!.id,
        gameType: req.body.game_type,
        betCoins: req.body.bet_coins,
        choice: req.body.choice,
      });
      res.status(200).json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  }

  static async getGameHistory(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const history = await EngagementService.getGameHistory(req.user!.id);
      res.status(200).json({ success: true, data: history });
    } catch (error: any) {
      next(error);
    }
  }
}
