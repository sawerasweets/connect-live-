import { Request, Response, NextFunction } from 'express';
import { AuthService } from '../services/auth.service';
import { AuthenticatedRequest } from '../middlewares/auth';
import { z } from 'zod';

export const registerSchema = z.object({
  username: z.string().trim().min(3).max(30).optional().or(z.literal('')),
  display_name: z.string().trim().min(2).max(50),
  email: z.string().trim().email().optional().or(z.literal('')),
  phone: z.string().trim().min(7).max(20).optional().or(z.literal('')),
  password: z.string().min(6),
  country_code: z.string().length(2).optional(),
  preferred_language: z.string().max(10).optional(),
  date_of_birth: z.string().optional(),
  role: z.enum(['USER', 'CREATOR']).optional(),
});

export const loginSchema = z.object({
  email_or_phone: z.string().trim().min(3),
  password: z.string().min(6),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(10),
});

export const changePasswordSchema = z.object({
  current_password: z.string().min(6),
  new_password: z.string().min(6),
});

export class AuthController {
  static async register(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await AuthService.register(req.body);
      res.status(201).json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  }

  static async login(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await AuthService.login(req.body);
      res.status(200).json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  }

  static async refresh(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await AuthService.refresh(req.body.refreshToken);
      res.status(200).json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  }

  static async logout(req: Request, res: Response, next: NextFunction) {
    try {
      await AuthService.logout(req.body?.refreshToken);
      res.status(200).json({ success: true, message: 'Logged out successfully.' });
    } catch (error: any) {
      next(error);
    }
  }

  static async getMe(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const user = await AuthService.getMe(req.user!.id);
      res.status(200).json({ success: true, data: user });
    } catch (error: any) {
      next(error);
    }
  }

  static async changePassword(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const result = await AuthService.changePassword(
        req.user!.id,
        req.body.current_password,
        req.body.new_password
      );
      res.status(200).json(result);
    } catch (error: any) {
      next(error);
    }
  }
}
