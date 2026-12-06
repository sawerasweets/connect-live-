import { Router } from 'express';
import { CreatorController, applyCreatorSchema, updateRatesSchema } from '../controllers/creator.controller';
import { authenticate } from '../middlewares/auth';
import { validateBody } from '../middlewares/validate';

const router = Router();

router.post('/apply', authenticate, validateBody(applyCreatorSchema), CreatorController.apply);
router.put('/rates', authenticate, validateBody(updateRatesSchema), CreatorController.updateRates);
router.get('/earnings', authenticate, CreatorController.getEarnings);

export default router;
