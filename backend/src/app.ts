import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import path from 'path';
import { config } from './config';
import { authRouter } from './routes/auth';
import { requirementRouter } from './routes/requirements';
import { requirementDefinitionRouter } from './routes/requirementDefinitions';
import { chatRouter } from './routes/chat';
import { userRouter } from './routes/users';
import { dashboardRouter } from './routes/dashboard';
import { competitorRouter } from './routes/competitors';
import { assetRouter } from './routes/assets';
import { externalSyncRouter } from './routes/externalSync';
import { designProjectRouter } from './routes/designProjects';
import { toolRouter } from './routes/tools';
import { skillRouter } from './routes/skills';
import { documentKnowledgeRouter } from './routes/documentKnowledge';
import { oxygenConnectorRouter } from './routes/oxygenConnectors';
import { reviewItemRouter } from './routes/reviewItems';
import { apiRateLimiter } from './middleware/rateLimit';
import { meetingRouter } from './modules/meetings/transport/meetingRoutes';
import { researchRouter } from './modules/research/transport/researchRoutes';

export function createApp() {
  const app = express();

  if (config.nodeEnv === 'production') {
    app.set('trust proxy', 1);
  }

  app.use(helmet());
  app.use(cors({ origin: config.cors.origin }));
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true }));

  app.use('/api', apiRateLimiter);

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  app.use('/api/auth', authRouter);
  app.use('/api/requirements', requirementRouter);
  app.use('/api/requirement-definitions', requirementDefinitionRouter);
  app.use('/api/chat', chatRouter);
  app.use('/api/users', userRouter);
  app.use('/api/dashboard', dashboardRouter);
  app.use('/api/competitors', competitorRouter);
  app.use('/api/assets', assetRouter);
  app.use('/api/external-sync', externalSyncRouter);
  app.use('/api/design-projects', designProjectRouter);
  app.use('/api/tools', toolRouter);
  app.use('/api/skills', skillRouter);
  app.use('/api/document-knowledge', documentKnowledgeRouter);
  app.use('/api/connectors', oxygenConnectorRouter);
  app.use('/api/review-items', reviewItemRouter);
  app.use('/api/meetings', meetingRouter);
  app.use('/api/research', researchRouter);

  app.use('/uploads', express.static(path.resolve(__dirname, '../uploads')));

  app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error(err.stack);
    res.status(500).json({ success: false, error: 'Internal server error' });
  });

  return app;
}

export const app = createApp();
