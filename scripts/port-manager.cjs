const net = require('net');
const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..');
const PORTS_DIR = path.join(ROOT_DIR, '.ports');

function ensurePortsDir() {
  if (!fs.existsSync(PORTS_DIR)) {
    fs.mkdirSync(PORTS_DIR, { recursive: true });
  }
}

/** 检测指定端口是否可用 */
function checkPort(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', (err) => {
      resolve(err.code !== 'EADDRINUSE');
    });
    server.once('listening', () => {
      server.close(() => resolve(true));
    });
    server.listen(port, '0.0.0.0');
  });
}

/** 从 startPort 开始寻找第一个可用端口 */
async function findAvailablePort(startPort, maxAttempts = 20) {
  for (let i = 0; i < maxAttempts; i++) {
    const port = startPort + i;
    const available = await checkPort(port);
    if (available) {
      return port;
    }
    console.log(`端口 ${port} 被占用，尝试端口 ${port + 1}`);
  }
  throw new Error(
    `无法找到可用端口，已尝试 ${startPort} 至 ${startPort + maxAttempts - 1}`
  );
}

/** 将服务实际端口写入记录 */
function writePort(service, port) {
  ensurePortsDir();
  fs.writeFileSync(path.join(PORTS_DIR, service), String(port), 'utf-8');
}

/** 读取服务实际端口 */
function readPort(service, fallback) {
  try {
    const portFile = path.join(PORTS_DIR, service);
    const port = parseInt(fs.readFileSync(portFile, 'utf-8').trim(), 10);
    if (!isNaN(port)) return port;
  } catch {
    // fallback
  }
  return fallback;
}

module.exports = {
  checkPort,
  findAvailablePort,
  writePort,
  readPort,
};
