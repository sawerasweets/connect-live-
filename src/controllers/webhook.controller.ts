import { Request, Response } from 'express';
import { verifyWebhookSignature } from '../utils/financial';
import { WalletService } from '../services/wallet.service';
import { config } from '../config';

export class WebhookController {
  static async handlePaymentWebhook(req: Request, res: Response): Promise<void> {
    const signature = req.headers['x-connectlive-signature'] as string;
    const rawPayload = JSON.stringify(req.body);

    if (!signature) {
      res.status(401).json({ success: false, error: 'Missing webhook signature header.' });
      return;
    }

    const isValid = verifyWebhookSignature(rawPayload, signature, config.webhook.secret);
    if (!isValid) {
      res.status(401).json({ success: false, error: 'Invalid webhook signature.' });
      return;
    }

    const event = req.body;

    // Process payment success event
    if (event.type === 'payment.succeeded') {
      try {
        await WalletService.processPurchase({
          userId: event.data.userId,
          provider: event.data.provider || 'STRIPE',
          packageId: event.data.packageId,
          providerTransactionId: event.data.transactionId,
          idempotencyKey: `webhook_${event.data.transactionId}`,
        });

        res.status(200).json({ received: true });
        return;
      } catch (err: any) {
        res.status(400).json({ success: false, error: err.message });
        return;
      }
    }

    res.status(200).json({ received: true, ignored: true });
  }
}
