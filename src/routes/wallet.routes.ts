import { Router } from 'express';
import { WalletController, verifyPurchaseSchema } from '../controllers/wallet.controller';
import { authenticate } from '../middlewares/auth';
import { validateBody } from '../middlewares/validate';

const router = Router();

router.get('/balance', authenticate, WalletController.getBalance);
router.get('/packages', authenticate, WalletController.getPackages);
router.get('/transactions', authenticate, WalletController.getTransactions);
router.post('/purchase/verify', authenticate, validateBody(verifyPurchaseSchema), WalletController.processPurchase);
router.post('/rewards/daily/claim', authenticate, WalletController.claimDailyReward);

export default router;
