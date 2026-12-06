import { Router } from 'express';
import { LiveController, startStreamSchema, sendGiftSchema } from '../controllers/live.controller';
import { authenticate } from '../middlewares/auth';
import { validateBody } from '../middlewares/validate';

const router = Router();

router.get('/gifts', authenticate, LiveController.getGifts);
router.get('/streams', authenticate, LiveController.getActiveStreams);
router.get('/streams/:streamId', authenticate, LiveController.getStreamDetails);
router.post('/start', authenticate, validateBody(startStreamSchema), LiveController.startStream);
router.post('/streams/:streamId/end', authenticate, LiveController.endStream);
router.post('/streams/:streamId/gift', authenticate, validateBody(sendGiftSchema), LiveController.sendGift);

export default router;
