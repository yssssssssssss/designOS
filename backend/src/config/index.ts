import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

type RuntimeConfig = {
  nodeEnv: string;
  db: {
    credential: string;
  };
  jwt: {
    secret: string;
  };
  cors: {
    origin: string;
  };
  asr?: {
    provider: string;
    apiKey: string;
  };
};

const weakJwtSecrets = new Set([
  '',
  'designos-secret-key',
  'your-jwt-secret-key-here',
  'secret',
]);

const weakDbPasswords = new Set(['', 'postgres', 'password', '123456']);

export function validateProductionConfig(runtimeConfig: RuntimeConfig) {
  if (runtimeConfig.nodeEnv !== 'production') return;

  const errors: string[] = [];
  if (weakJwtSecrets.has(runtimeConfig.jwt.secret) || runtimeConfig.jwt.secret.length < 32) {
    errors.push('JWT_SECRET must be set to a strong value with at least 32 characters');
  }
  if (weakDbPasswords.has(runtimeConfig.db.credential)) {
    errors.push('DB_PASS must not use an empty or default password');
  }
  if (!runtimeConfig.cors.origin || runtimeConfig.cors.origin === '*') {
    errors.push('CORS_ORIGIN must be explicit in production');
  }
  if (runtimeConfig.asr?.provider === 'qwen' && !runtimeConfig.asr.apiKey) {
    errors.push('ASR_API_KEY must be set when ASR_PROVIDER=qwen');
  }

  if (errors.length > 0) {
    throw new Error(`Invalid production configuration: ${errors.join('; ')}`);
  }
}

export const config = {
  port: parseInt(process.env.PORT || '8090', 10),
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
    timeoutMs: parseInt(process.env.AI_TIMEOUT_MS || '30000', 10),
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
  meetingLlm: {
    enabled: process.env.MEETING_LLM_ENABLED !== 'false',
    provider: process.env.MEETING_LLM_PROVIDER || process.env.AI_DEFAULT_PROVIDER || 'openai',
    model: process.env.MEETING_LLM_MODEL || undefined,
    timeoutMs: parseInt(process.env.MEETING_LLM_TIMEOUT_MS || '8000', 10),
    maxTokens: parseInt(process.env.MEETING_LLM_MAX_TOKENS || '1200', 10),
    fallbackRules: process.env.MEETING_LLM_FALLBACK_RULES !== 'false',
  },
  asr: {
    provider: process.env.ASR_PROVIDER || 'mock',
    model: process.env.ASR_MODEL || 'qwen3-asr-flash-realtime',
    baseWsUrl: process.env.ASR_BASE_WS_URL || 'wss://dashscope.aliyuncs.com/api-ws/v1/realtime',
    apiKey: process.env.ASR_API_KEY || process.env.DASHSCOPE_API_KEY || '',
    sampleRate: parseInt(process.env.ASR_SAMPLE_RATE || '16000', 10),
    audioFormat: process.env.ASR_AUDIO_FORMAT || 'pcm16',
  },
  researchTools: {
    baseUrl: process.env.RESEARCH_TOOLS_BASE_URL || '',
    apiKey: process.env.RESEARCH_TOOLS_API_KEY || '',
    timeoutMs: parseInt(process.env.RESEARCH_TOOLS_TIMEOUT_MS || '120000', 10),
  },
  cors: {
    origin: process.env.CORS_ORIGIN || 'http://localhost:3000',
  },
};
