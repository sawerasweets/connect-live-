import { Response, NextFunction } from 'express';
import { AdminService } from '../services/admin.service';
import { AuthenticatedRequest } from '../middlewares/auth';
import { z } from 'zod';

export const updateSettingSchema = z.object({
  setting_key: z.string().min(2),
  setting_value: z.string().min(1),
  reason: z.string().min(3),
  currency_or_scope: z.string().optional(),
});

export const reviewCreatorSchema = z.object({
  approved: z.boolean(),
  reason: z.string().optional(),
});

export const updateUserStatusSchema = z.object({
  account_status: z.enum(['ACTIVE', 'SUSPENDED', 'BANNED']),
  reason: z.string().min(3),
});

export const resolveReportSchema = z.object({
  action_taken: z.string().min(2),
});

export class AdminController {
  static async getStats(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const stats = await AdminService.getDashboardStats();
      res.status(200).json({ success: true, data: stats });
    } catch (error: any) {
      next(error);
    }
  }

  static async getSettings(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const settings = await AdminService.getSettings();
      res.status(200).json({ success: true, data: settings });
    } catch (error: any) {
      next(error);
    }
  }

  static async updateSetting(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const updated = await AdminService.updateSetting({
        adminId: req.user!.id,
        settingKey: req.body.setting_key,
        settingValue: req.body.setting_value,
        reason: req.body.reason,
        currencyOrScope: req.body.currency_or_scope,
      });
      res.status(200).json({ success: true, data: updated });
    } catch (error: any) {
      next(error);
    }
  }

  static async reviewCreator(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const creatorUserId = req.params.creatorUserId as string;
      const result = await AdminService.reviewCreator(
        req.user!.id,
        creatorUserId,
        req.body.approved,
        req.body.reason
      );
      res.status(200).json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  }

  static async updateUserStatus(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.params.userId as string;
      const result = await AdminService.updateUserAccountStatus(
        req.user!.id,
        userId,
        req.body.account_status,
        req.body.reason
      );
      res.status(200).json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  }

  static async getPendingReports(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const reports = await AdminService.getPendingReports();
      res.status(200).json({ success: true, data: reports });
    } catch (error: any) {
      next(error);
    }
  }

  static async resolveReport(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const reportId = req.params.reportId as string;
      const result = await AdminService.resolveReport(
        req.user!.id,
        reportId,
        req.body.action_taken
      );
      res.status(200).json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  }

  static async getAuditLogs(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 50;
      const offset = req.query.offset ? parseInt(req.query.offset as string, 10) : 0;
      const result = await AdminService.getAuditLogs(limit, offset);
      res.status(200).json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  }

  static async getWithdrawals(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const status = req.query.status as string | undefined;
      const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 50;
      const offset = req.query.offset ? parseInt(req.query.offset as string, 10) : 0;
      const result = await AdminService.getAllWithdrawals(status, limit, offset);
      res.status(200).json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  }

  static async getUsers(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const role = req.query.role as string | undefined;
      const search = req.query.search as string | undefined;
      const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 50;
      const offset = req.query.offset ? parseInt(req.query.offset as string, 10) : 0;
      const result = await AdminService.getAllUsers(role, search, limit, offset);
      res.status(200).json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  }

  static async getTransactions(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 50;
      const offset = req.query.offset ? parseInt(req.query.offset as string, 10) : 0;
      const result = await AdminService.getAllTransactions(limit, offset);
      res.status(200).json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  }
}

