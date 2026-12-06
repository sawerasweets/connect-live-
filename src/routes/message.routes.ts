import { Router } from 'express';
import { MessageController, sendMessageSchema } from '../controllers/message.controller';
import { authenticate } from '../middlewares/auth';
import { validateBody } from '../middlewares/validate';

const router = Router();

router.post('/send', authenticate, validateBody(sendMessageSchema), MessageController.sendMessage);
router.get('/conversations', authenticate, MessageController.getConversations);
router.get('/:otherUserId', authenticate, MessageController.getMessages);

export default router;
