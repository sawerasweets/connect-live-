import { Response, NextFunction } from 'express';
import { LiveService } from '../services/live.service';
import { AuthenticatedRequest } from '../middlewares/auth';
import { z } from 'zod';
import { getIoInstance } from '../sockets/callSocket';

export const startStreamSchema = z.object({
  title: z.string().min(2).max(120),
  category: z.string().min(2).max(40).optional(),
});

export const sendGiftSchema = z.object({
  gift_id: z.string().uuid(),
  quantity: z.number().int().min(1).max(99).optional(),
});

export class LiveController {
  static async getGifts(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const gifts = await LiveService.getGiftCatalog();
      res.status(200).json({ success: true, data: gifts });
    } catch (error: any) {
      next(error);
    }
  }

  static async getActiveStreams(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const streams = await LiveService.getActiveStreams();
      res.status(200).json({ success: true, data: streams });
    } catch (error: any) {
      next(error);
    }
  }

  static async getStreamDetails(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const stream = await LiveService.getStreamById(req.params.streamId as string);
      res.status(200).json({ success: true, data: stream });
    } catch (error: any) {
      next(error);
    }
  }

  static async startStream(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const stream = await LiveService.startStream(
        req.user!.id,
        req.body.title,
        req.body.category
      );
      const io = getIoInstance();
      if (io) {
        io.emit('live:stream-started', stream);
      }
      res.status(201).json({ success: true, data: stream });
    } catch (error: any) {
      next(error);
    }
  }

  static async endStream(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const streamId = req.params.streamId as string;
      const stream = await LiveService.endStream(streamId, req.user!.id);
      const io = getIoInstance();
      if (io) {
        io.to(`live_${streamId}`).emit('live:ended', { streamId });
        io.emit('live:stream-ended', { streamId });
      }
      res.status(200).json({ success: true, data: stream });
    } catch (error: any) {
      next(error);
    }
  }

  static async sendGift(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const streamId = req.params.streamId as string;
      const result = await LiveService.sendGift({
        streamId,
        senderId: req.user!.id,
        giftId: req.body.gift_id,
        quantity: req.body.quantity || 1,
      });

      const io = getIoInstance();
      if (io) {
        io.to(`live_${streamId}`).emit('live:gift', {
          streamId,
          gift: result.live_gift,
          animation_type: result.gift_item.animation_type,
          sender: result.sender,
          total_gifts_coins: result.total_gifts_coins,
        });
      }

      res.status(200).json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  }
}
