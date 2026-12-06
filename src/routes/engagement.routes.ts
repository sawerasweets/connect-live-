import { Router } from 'express';
import { EngagementController, playGameSchema } from '../controllers/engagement.controller';
import { authenticate } from '../middlewares/auth';
import { validateBody } from '../middlewares/validate';

const router = Router();

router.get('/tasks', authenticate, EngagementController.getTasks);
router.post('/tasks/:taskKey/claim', authenticate, EngagementController.claimTask);
router.post('/games/play', authenticate, validateBody(playGameSchema), EngagementController.playGame);
router.get('/games/history', authenticate, EngagementController.getGameHistory);

export default router;
