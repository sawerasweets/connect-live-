import express, { Application, Request, Response } from 'express';
import path from 'path';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { config } from './config';
import { errorHandler } from './middlewares/errorHandler';
import prisma from './lib/prisma';

// Route imports
import authRoutes from './routes/auth.routes';
import userRoutes from './routes/user.routes';
import creatorRoutes from './routes/creator.routes';
import callRoutes from './routes/call.routes';
import messageRoutes from './routes/message.routes';
import walletRoutes from './routes/wallet.routes';
import withdrawalRoutes from './routes/withdrawal.routes';
import adminRoutes from './routes/admin.routes';
import webhookRoutes from './routes/webhook.routes';
import socialRoutes from './routes/social.routes';
import reelRoutes from './routes/reel.routes';
import liveRoutes from './routes/live.routes';
import engagementRoutes from './routes/engagement.routes';

const app: Application = express();
app.set('trust proxy', 1);

// Security and utility middlewares
app.use(helmet({ crossOriginResourcePolicy: false, contentSecurityPolicy: false }));
app.use(
  cors({
    origin: config.corsOrigin === '*' ? true : config.corsOrigin.split(','),
    credentials: true,
  })
);
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use('/uploads', express.static(path.join(process.cwd(), 'uploads')));
app.use(express.static(path.join(process.cwd(), 'public')));

// Rate limiting behind Cloudflare / Hostinger proxy (disabled in test mode)
if (process.env.NODE_ENV !== 'test') {
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 500,
    standardHeaders: true,
    legacyHeaders: false,
    validate: { xForwardedForHeader: false },
    keyGenerator: (req: Request) => {
      const cfIp = req.headers['cf-connecting-ip'];
      if (typeof cfIp === 'string' && cfIp.trim()) return cfIp.trim();
      return req.ip || 'unknown';
    },
    message: { success: false, error: 'Too many requests. Please try again later.' },
  });
  app.use('/api/', limiter);
}

// Health check endpoint
app.get('/health', async (req: Request, res: Response) => {
  let dbReady = false;
  let usersCount = 0;
  try {
    usersCount = await prisma.user.count();
    dbReady = true;
  } catch {
    dbReady = false;
  }
  const dbUrl = process.env.DATABASE_URL || '';
  const storageMode = dbUrl.startsWith('file:/')
    ? 'persistent-home-sqlite'
    : dbUrl.startsWith('file:')
      ? 'local-sqlite'
      : 'external-db';

  res.status(200).json({
    status: 'healthy',
    service: 'ConnectLive Backend API',
    version: '1.0.2',
    timestamp: new Date().toISOString(),
    environment: config.nodeEnv,
    database: {
      ready: dbReady,
      storage: storageMode,
      usersCount,
    },
  });
});

// Explicit APK download route with clean filename
app.get('/download', (req: Request, res: Response) => {
  const apkPath = path.join(process.cwd(), 'public', 'downloads', 'ConnectLive.apk');
  res.download(apkPath, 'ConnectLive.apk', (err) => {
    if (err && !res.headersSent) {
      res.status(404).json({ success: false, error: 'APK file is being prepared. Please check back shortly.' });
    }
  });
});

// Mount API routes
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/creators', creatorRoutes);
app.use('/api/calls', callRoutes);
app.use('/api/messages', messageRoutes);
app.use('/api/wallet', walletRoutes);
app.use('/api/withdrawals', withdrawalRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/webhooks', webhookRoutes);
app.use('/api/social', socialRoutes);
app.use('/api/reels', reelRoutes);
app.use('/api/live', liveRoutes);
app.use('/api/engagement', engagementRoutes);

// 404 Route Handler
app.use((req: Request, res: Response) => {
  res.status(404).json({ success: false, error: `Route not found: ${req.method} ${req.originalUrl}` });
});

// Central Error Handler
app.use(errorHandler);

export default app;
