import { Router } from 'express';
import {
  CallController,
  initiateCallSchema,
  rejectCallSchema,
  endCallSchema,
} from '../controllers/call.controller';
import { authenticate } from '../middlewares/auth';
import { validateBody } from '../middlewares/validate';

const router = Router();

router.get('/eligibility/free/:creatorId', authenticate, CallController.checkFreeEligibility);
router.post('/initiate', authenticate, validateBody(initiateCallSchema), CallController.initiate);
router.post('/:sessionId/accept', authenticate, CallController.accept);
router.post('/:sessionId/reject', authenticate, validateBody(rejectCallSchema), CallController.reject);
router.post('/:sessionId/end', authenticate, validateBody(endCallSchema), CallController.end);
router.get('/history', authenticate, CallController.getHistory);

export default router;
