import { Router } from 'express';
import { UserController, updateProfileSchema, reportSchema } from '../controllers/user.controller';
import { authenticate } from '../middlewares/auth';
import { validateBody } from '../middlewares/validate';

const router = Router();

router.get('/discovery', authenticate, UserController.getDiscovery);
router.get('/blocked', authenticate, UserController.getBlockedUsers);
router.get('/profile/:userId', authenticate, UserController.getProfile);
router.put('/profile', authenticate, validateBody(updateProfileSchema), UserController.updateProfile);
router.post('/block/:targetUserId', authenticate, UserController.blockUser);
router.delete('/block/:targetUserId', authenticate, UserController.unblockUser);
router.post('/report', authenticate, validateBody(reportSchema), UserController.reportUser);

export default router;
