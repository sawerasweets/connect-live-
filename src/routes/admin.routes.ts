import { Router } from 'express';
import {
  AdminController,
  updateSettingSchema,
  reviewCreatorSchema,
  updateUserStatusSchema,
  resolveReportSchema,
} from '../controllers/admin.controller';
import { authenticate, requireRole } from '../middlewares/auth';
import { validateBody } from '../middlewares/validate';

const router = Router();

// Protect all admin routes with authentication and ADMIN role requirement
router.use(authenticate, requireRole(['ADMIN']));

router.get('/stats', AdminController.getStats);
router.get('/settings', AdminController.getSettings);
router.put('/settings', validateBody(updateSettingSchema), AdminController.updateSetting);
router.post('/creators/:creatorUserId/review', validateBody(reviewCreatorSchema), AdminController.reviewCreator);
router.put('/users/:userId/status', validateBody(updateUserStatusSchema), AdminController.updateUserStatus);
router.get('/reports', AdminController.getPendingReports);
router.post('/reports/:reportId/resolve', validateBody(resolveReportSchema), AdminController.resolveReport);
router.get('/audit-logs', AdminController.getAuditLogs);
router.get('/withdrawals', AdminController.getWithdrawals);
router.get('/users', AdminController.getUsers);
router.get('/transactions', AdminController.getTransactions);

export default router;
