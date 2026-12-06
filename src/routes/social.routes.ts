import { Router } from 'express';
import { SocialController } from '../controllers/social.controller';
import { authenticate } from '../middlewares/auth';

const router = Router();

router.post('/follow/:userId', authenticate, SocialController.toggleFollow);
router.get('/followers/:userId', authenticate, SocialController.getFollowers);
router.get('/following/:userId', authenticate, SocialController.getFollowing);

export default router;
