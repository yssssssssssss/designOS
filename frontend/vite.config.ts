import { defineConfig, Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import fs from 'fs'

const ROOT = path.resolve(__dirname, '..')
const PORTS_DIR = path.join(ROOT, '.ports')

function readPort(service: string, fallback: number): number {
  try {
    const port = parseInt(fs.readFileSync(path.join(PORTS_DIR, service), 'utf-8').trim(), 10)
    if (!isNaN(port)) return port
  } catch {
    // fallback
  }
  return fallback
}

function writePortPlugin(service: string, fallbackPort: number): Plugin {
  return {
    name: 'write-port',
    configureServer(server) {
      server.httpServer?.once('listening', () => {
        const address = server.httpServer?.address()
        const port = typeof address === 'object' && address ? address.port : fallbackPort
        if (!fs.existsSync(PORTS_DIR)) {
          fs.mkdirSync(PORTS_DIR, { recursive: true })
        }
        fs.writeFileSync(path.join(PORTS_DIR, service), String(port), 'utf-8')
        console.log(`[${service}] 实际端口已记录: ${port}`)
      })
    },
  }
}

const backendPort = parseInt(process.env.BACKEND_PORT || '', 10) || readPort('backend', 8090)
const frontendPort = parseInt(process.env.FRONTEND_PORT || '3000', 10)

export default defineConfig({
  plugins: [react(), writePortPlugin('frontend', frontendPort)],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: frontendPort,
    strictPort: true,
    proxy: {
      '/api': {
        target: `http://localhost:${backendPort}`,
        changeOrigin: true,
        ws: true,
      },
      '/uploads': {
        target: `http://localhost:${backendPort}`,
        changeOrigin: true,
      },
    },
  },
})
