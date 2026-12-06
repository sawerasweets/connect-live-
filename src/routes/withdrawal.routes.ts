import { Router } from 'express';
import {
  WithdrawalController,
  createWithdrawalSchema,
  reviewWithdrawalSchema,
} from '../controllers/withdrawal.controller';
import { authenticate, requireRole } from '../middlewares/auth';
import { validateBody } from '../middlewares/validate';

const router = Router();

router.post(
  '/request',
  authenticate,
  requireRole(['CREATOR', 'ADMIN']),
  validateBody(createWithdrawalSchema),
  WithdrawalController.requestWithdrawal
);

router.get(
  '/my',
  authenticate,
  requireRole(['CREATOR', 'ADMIN']),
  WithdrawalController.getWithdrawals
);

router.post(
  '/:requestId/review',
  authenticate,
  requireRole(['ADMIN']),
  validateBody(reviewWithdrawalSchema),
  WithdrawalController.reviewWithdrawal
);

export default router;
