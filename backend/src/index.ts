import fs from 'fs';
import path from 'path';
import { config } from './config';
import { app } from './app';

function recordBackendPort(port: number) {
  const portsDir = path.resolve(__dirname, '../../.ports');
  if (!fs.existsSync(portsDir)) {
    fs.mkdirSync(portsDir, { recursive: true });
  }
  fs.writeFileSync(path.join(portsDir, 'backend'), String(port), 'utf-8');
}

function startServer() {
  const port = config.port;
  const server = app.listen(port, () => {
    recordBackendPort(port);
    console.log(`DesignOS API server running on fixed port ${port}`);
  });

  server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`DesignOS API port ${port} is already in use. Run "npm run stop" before starting again.`);
      process.exit(1);
    }
    throw err;
  });
}

startServer();
