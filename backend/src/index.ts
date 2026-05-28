import net from 'net';
import fs from 'fs';
import path from 'path';
import { config } from './config';
import { app } from './app';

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
