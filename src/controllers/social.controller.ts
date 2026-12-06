import { Response, NextFunction } from 'express';
import { SocialService } from '../services/social.service';
import { AuthenticatedRequest } from '../middlewares/auth';

export class SocialController {
  static async toggleFollow(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const targetUserId = req.params.userId as string;
      const result = await SocialService.toggleFollow(req.user!.id, targetUserId);
      res.status(200).json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  }

  static async getFollowers(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const targetUserId = req.params.userId as string;
      const followers = await SocialService.getFollowers(targetUserId, req.user?.id);
      res.status(200).json({ success: true, data: followers });
    } catch (error: any) {
      next(error);
    }
  }

  static async getFollowing(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const targetUserId = req.params.userId as string;
      const following = await SocialService.getFollowing(targetUserId, req.user?.id);
      res.status(200).json({ success: true, data: following });
    } catch (error: any) {
      next(error);
    }
  }
}
