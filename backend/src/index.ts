import fs from 'fs';
import http from 'http';
import path from 'path';
import { config, validateProductionConfig } from './config';
import { app } from './app';
import { attachMeetingDesktopAsrSocket } from './modules/meetings/transport/meetingDesktopAsrSocket';
import { attachMeetingAsrRealtimeSocket } from './modules/meetings/transport/meetingAsrRealtimeSocket';
import { listTools } from './services/toolRegistry';

function recordBackendPort(port: number) {
  const portsDir = path.resolve(__dirname, '../../.ports');
  if (!fs.existsSync(portsDir)) {
    fs.mkdirSync(portsDir, { recursive: true });
  }
  fs.writeFileSync(path.join(portsDir, 'backend'), String(port), 'utf-8');
}

function startServer() {
  validateProductionConfig(config);
  const port = config.port;
  const server = http.createServer(app);
  attachMeetingAsrRealtimeSocket(server);
  attachMeetingDesktopAsrSocket(server);

  server.listen(port, () => {
    recordBackendPort(port);
    const toolCommands = listTools().map((tool) => tool.command).join(', ');
    console.log(`DesignOS API server running on fixed port ${port}`);
    console.log(`Registered project tools: ${toolCommands}`);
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
