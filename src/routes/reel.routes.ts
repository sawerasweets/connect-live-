import { Router } from 'express';
import path from 'path';
import fs from 'fs';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';
import { ReelController, createReelSchema, commentReelSchema } from '../controllers/reel.controller';
import { authenticate } from '../middlewares/auth';
import { validateBody } from '../middlewares/validate';

const uploadDir = path.join(process.cwd(), 'uploads', 'reels');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '.mp4') || '.mp4';
    cb(null, `${uuidv4()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB max video upload
});

const router = Router();

router.get('/', authenticate, ReelController.getFeed);
router.get('/user/:userId', authenticate, ReelController.getUserReels);
router.post('/upload', authenticate, upload.single('video'), ReelController.uploadVideo);
router.post('/', authenticate, validateBody(createReelSchema), ReelController.createReel);
router.post('/:reelId/like', authenticate, ReelController.toggleLike);
router.get('/:reelId/comments', authenticate, ReelController.getComments);
router.post('/:reelId/comments', authenticate, validateBody(commentReelSchema), ReelController.addComment);
router.post('/:reelId/view', authenticate, ReelController.recordView);
router.delete('/:reelId', authenticate, ReelController.deleteReel);

export default router;
