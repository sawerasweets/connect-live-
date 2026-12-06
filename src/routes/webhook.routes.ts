import { Router } from 'express';
import { WebhookController } from '../controllers/webhook.controller';

const router = Router();

router.post('/payment', WebhookController.handlePaymentWebhook);

export default router;
