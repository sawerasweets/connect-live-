import { Response, NextFunction } from 'express';
import { CallService } from '../services/call.service';
import { AuthenticatedRequest } from '../middlewares/auth';
import { z } from 'zod';

export const initiateCallSchema = z.object({
  creator_id: z.string().uuid(),
  call_type: z.enum(['FREE', 'PAID']),
});

export const rejectCallSchema = z.object({
  reason: z.string().optional(),
});

export const endCallSchema = z.object({
  reason: z.string().optional(),
});

export class CallController {
  static async checkFreeEligibility(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const creatorId = req.params.creatorId as string;
      const result = await CallService.checkFreeCallEligibility(req.user!.id, creatorId);
      res.status(200).json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  }

  static async initiate(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const result = await CallService.initiateCall(
        req.user!.id,
        req.body.creator_id,
        req.body.call_type
      );
      res.status(201).json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  }

  static async accept(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const sessionId = req.params.sessionId as string;
      const result = await CallService.acceptCall(sessionId, req.user!.id);
      res.status(200).json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  }

  static async reject(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const sessionId = req.params.sessionId as string;
      const result = await CallService.rejectCall(
        sessionId,
        req.user!.id,
        req.body?.reason
      );
      res.status(200).json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  }

  static async end(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const sessionId = req.params.sessionId as string;
      const result = await CallService.endCall(
        sessionId,
        req.body?.reason
      );
      res.status(200).json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  }

  static async getHistory(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 20;
      const offset = req.query.offset ? parseInt(req.query.offset as string, 10) : 0;
      const history = await CallService.getCallHistory(req.user!.id, limit, offset);
      res.status(200).json({ success: true, data: history });
    } catch (error: any) {
      next(error);
    }
  }
}
