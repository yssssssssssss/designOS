import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

export const config = {
  port: parseInt(process.env.PORT || '8080', 10),
  nodeEnv: process.env.NODE_ENV || 'development',
  db: {
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '5432', 10),
    name: process.env.DB_NAME || 'designos',
    user: process.env.DB_USER || 'postgres',
    credential: process.env.DB_PASS || 'postgres',
  },
  jwt: {
    secret: process.env.JWT_SECRET || 'designos-secret-key',
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  },
  ai: {
    defaultProvider: process.env.AI_DEFAULT_PROVIDER || 'openai',
    analyzeTimeoutMs: parseInt(process.env.AI_ANALYZE_TIMEOUT_MS || '15000', 10),
    openai: {
      apiKey: process.env.OPENAI_API_KEY || '',
      model: process.env.OPENAI_MODEL || 'gpt-4o',
      baseUrl: process.env.OPENAI_BASE_URL,
    },
    jdcloud: {
      apiKey: process.env.JDCLOUD_OPENAI_API_KEY || '',
      model: process.env.JDCLOUD_OPENAI_AUDIT_MODEL || 'GPT-5.5',
      baseUrl: process.env.JDCLOUD_OPENAI_BASE_URL || '',
    },
  },
  cors: {
    origin: process.env.CORS_ORIGIN || 'http://localhost:3000',
  },
};
