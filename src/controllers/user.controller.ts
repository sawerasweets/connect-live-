import { Response, NextFunction } from 'express';
import { UserService } from '../services/user.service';
import { AuthenticatedRequest } from '../middlewares/auth';
import { z } from 'zod';

export const updateProfileSchema = z.object({
  username: z.string().trim().min(3).max(30).optional().or(z.literal('')),
  display_name: z.string().trim().min(2).max(50).optional(),
  phone: z.string().trim().min(7).max(20).optional().or(z.literal('')),
  avatar_url: z.string().url().optional(),
  bio: z.string().max(500).optional(),
  country_code: z.string().length(2).optional(),
  preferred_language: z.string().max(10).optional(),
});

export const reportSchema = z.object({
  reported_user_id: z.string().uuid(),
  reason: z.string().min(3).max(500),
  evidence_reference: z.string().optional(),
});

export class UserController {
  static async getDiscovery(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const filters = {
        country: req.query.country as string | undefined,
        language: req.query.language as string | undefined,
        onlineOnly: req.query.online === 'true',
        role: req.query.role as string | undefined,
        query: req.query.q as string | undefined,
        currentUserId: req.user?.id,
        limit: req.query.limit ? parseInt(req.query.limit as string, 10) : 20,
        offset: req.query.offset ? parseInt(req.query.offset as string, 10) : 0,
      };

      const result = await UserService.getDiscoveryUsers(filters);
      res.status(200).json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  }

  static async getProfile(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const targetUserId = req.params.userId as string;
      const profile = await UserService.getUserProfile(targetUserId, req.user?.id);
      res.status(200).json({ success: true, data: profile });
    } catch (error: any) {
      next(error);
    }
  }

  static async updateProfile(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const updated = await UserService.updateProfile(req.user!.id, req.body);
      res.status(200).json({ success: true, data: updated });
    } catch (error: any) {
      next(error);
    }
  }

  static async blockUser(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const targetUserId = req.params.targetUserId as string;
      const result = await UserService.blockUser(req.user!.id, targetUserId);
      res.status(200).json(result);
    } catch (error: any) {
      next(error);
    }
  }

  static async unblockUser(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const targetUserId = req.params.targetUserId as string;
      const result = await UserService.unblockUser(req.user!.id, targetUserId);
      res.status(200).json(result);
    } catch (error: any) {
      next(error);
    }
  }

  static async getBlockedUsers(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const list = await UserService.getBlockedUsers(req.user!.id);
      res.status(200).json({ success: true, data: list });
    } catch (error: any) {
      next(error);
    }
  }

  static async reportUser(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const report = await UserService.reportUser(
        req.user!.id,
        req.body.reported_user_id,
        req.body.reason,
        req.body.evidence_reference
      );
      res.status(201).json({ success: true, data: report });
    } catch (error: any) {
      next(error);
    }
  }
}
