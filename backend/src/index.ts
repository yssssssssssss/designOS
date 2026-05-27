import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import path from 'path';
import net from 'net';
import fs from 'fs';
import { config } from './config';
import { authRouter } from './routes/auth';
import { requirementRouter } from './routes/requirements';
import { chatRouter } from './routes/chat';
import { userRouter } from './routes/users';
import { dashboardRouter } from './routes/dashboard';
import { competitorRouter } from './routes/competitors';
import { assetRouter } from './routes/assets';

const app = express();

// Security middleware
app.use(helmet());
app.use(cors({ origin: config.cors.origin }));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
});
app.use(limiter);

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// API routes
app.use('/api/auth', authRouter);
app.use('/api/requirements', requirementRouter);
app.use('/api/chat', chatRouter);
app.use('/api/users', userRouter);
app.use('/api/dashboard', dashboardRouter);
app.use('/api/competitors', competitorRouter);
app.use('/api/assets', assetRouter);

// 静态文件服务：上传的图片
app.use('/uploads', express.static(path.resolve(__dirname, '../uploads')));

// Error handler
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error(err.stack);
  res.status(500).json({ success: false, error: 'Internal server error' });
});

// 检测端口是否可用
function findAvailablePort(startPort: number, maxPort: number = startPort + 20): Promise<number> {
  return new Promise((resolve, reject) => {
    const tryPort = (port: number) => {
      if (port > maxPort) {
        reject(new Error(`无法找到可用端口，已尝试 ${startPort} 至 ${maxPort}`));
        return;
      }
      const server = net.createServer();
      server.once('error', (err: any) => {
        if (err.code === 'EADDRINUSE') {
          console.log(`端口 ${port} 被占用，尝试端口 ${port + 1}`);
          tryPort(port + 1);
        } else {
          reject(err);
        }
      });
      server.once('listening', () => {
        server.close(() => resolve(port));
      });
      server.listen(port, '0.0.0.0');
    };
    tryPort(startPort);
  });
}

async function startServer() {
  const PORT = await findAvailablePort(config.port);

  // 将实际使用的端口写入统一记录目录，供前端和状态脚本读取
  const portsDir = path.resolve(__dirname, '../../.ports');
  if (!fs.existsSync(portsDir)) {
    fs.mkdirSync(portsDir, { recursive: true });
  }
  fs.writeFileSync(path.join(portsDir, 'backend'), String(PORT), 'utf-8');

  app.listen(PORT, () => {
    console.log(`DesignOS API server running on port ${PORT}`);
  });
}

startServer();
