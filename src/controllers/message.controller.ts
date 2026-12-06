import { Response, NextFunction } from 'express';
import { MessageService } from '../services/message.service';
import { AuthenticatedRequest } from '../middlewares/auth';
import { z } from 'zod';

export const sendMessageSchema = z.object({
  receiver_id: z.string().uuid(),
  content: z.string().min(1).max(2000),
  message_type: z.enum(['TEXT', 'IMAGE', 'SYSTEM']).optional(),
});

export class MessageController {
  static async sendMessage(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const message = await MessageService.sendMessage(
        req.user!.id,
        req.body.receiver_id,
        req.body.content,
        req.body.message_type
      );
      res.status(201).json({ success: true, data: message });
    } catch (error: any) {
      next(error);
    }
  }

  static async getMessages(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 50;
      const offset = req.query.offset ? parseInt(req.query.offset as string, 10) : 0;
      const otherUserId = req.params.otherUserId as string;
      const messages = await MessageService.getMessages(
        req.user!.id,
        otherUserId,
        limit,
        offset
      );
      res.status(200).json({ success: true, data: messages });
    } catch (error: any) {
      next(error);
    }
  }

  static async getConversations(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const conversations = await MessageService.getConversations(req.user!.id);
      res.status(200).json({ success: true, data: conversations });
    } catch (error: any) {
      next(error);
    }
  }
}
