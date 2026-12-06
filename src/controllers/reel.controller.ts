import { Response, NextFunction } from 'express';
import { ReelService } from '../services/reel.service';
import { AuthenticatedRequest } from '../middlewares/auth';
import { z } from 'zod';

export const createReelSchema = z.object({
  title: z.string().min(2).max(120),
  caption: z.string().max(500).optional(),
  video_url: z.string().min(1),
  thumbnail_url: z.string().optional(),
  music_name: z.string().max(80).optional(),
});

export const commentReelSchema = z.object({
  content: z.string().min(1).max(300),
});

export class ReelController {
  static async getFeed(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 20;
      const offset = req.query.offset ? parseInt(req.query.offset as string, 10) : 0;
      const data = await ReelService.getReelsFeed(req.user?.id, limit, offset);
      res.status(200).json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  }

  static async getUserReels(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const reels = await ReelService.getUserReels(req.params.userId as string, req.user?.id);
      res.status(200).json({ success: true, data: reels });
    } catch (error: any) {
      next(error);
    }
  }

  static async createReel(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const reel = await ReelService.createReel(req.user!.id, req.body);
      res.status(201).json({ success: true, data: reel });
    } catch (error: any) {
      next(error);
    }
  }

  static async uploadVideo(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const file = (req as any).file;
      if (!file) {
        res.status(400).json({ success: false, error: 'Please select a video file to upload.' });
        return;
      }
      const baseUrl = `${req.protocol}://${req.get('host')}`;
      const videoUrl = `${baseUrl}/uploads/reels/${file.filename}`;
      res.status(201).json({
        success: true,
        data: {
          filename: file.filename,
          video_url: videoUrl,
          relative_path: `/uploads/reels/${file.filename}`,
          size: file.size,
        },
      });
    } catch (error: any) {
      next(error);
    }
  }

  static async toggleLike(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const result = await ReelService.toggleLike(req.params.reelId as string, req.user!.id);
      res.status(200).json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  }

  static async getComments(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const comments = await ReelService.getComments(req.params.reelId as string);
      res.status(200).json({ success: true, data: comments });
    } catch (error: any) {
      next(error);
    }
  }

  static async addComment(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const result = await ReelService.addComment(
        req.params.reelId as string,
        req.user!.id,
        req.body.content
      );
      res.status(201).json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  }

  static async recordView(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const result = await ReelService.recordView(req.params.reelId as string);
      res.status(200).json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  }

  static async deleteReel(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const result = await ReelService.deleteReel(req.params.reelId as string, req.user!.id);
      res.status(200).json(result);
    } catch (error: any) {
      next(error);
    }
  }
}
