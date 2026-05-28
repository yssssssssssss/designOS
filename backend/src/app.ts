import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import path from 'path';
import { config } from './config';
import { authRouter } from './routes/auth';
import { requirementRouter } from './routes/requirements';
import { chatRouter } from './routes/chat';
import { userRouter } from './routes/users';
import { dashboardRouter } from './routes/dashboard';
import { competitorRouter } from './routes/competitors';
import { assetRouter } from './routes/assets';

export function createApp() {
  const app = express();

  app.use(helmet());
  app.use(cors({ origin: config.cors.origin }));
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true }));

  app.use(rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 100,
  }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  app.use('/api/auth', authRouter);
  app.use('/api/requirements', requirementRouter);
  app.use('/api/chat', chatRouter);
  app.use('/api/users', userRouter);
  app.use('/api/dashboard', dashboardRouter);
  app.use('/api/competitors', competitorRouter);
  app.use('/api/assets', assetRouter);

  app.use('/uploads', express.static(path.resolve(__dirname, '../uploads')));

  app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error(err.stack);
    res.status(500).json({ success: false, error: 'Internal server error' });
  });

  return app;
}

export const app = createApp();
