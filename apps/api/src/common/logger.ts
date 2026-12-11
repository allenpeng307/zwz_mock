import { createWriteStream, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import pino from 'pino';
import { env } from './env';

mkdirSync(env.LOG_DIR, { recursive: true });

const dateStamp = new Date().toISOString().slice(0, 10);
const logFile = join(env.LOG_DIR, `api-${dateStamp}.log`);

export const logger = pino(
  {
    level: env.LOG_LEVEL,
    redact: {
      paths: ['password', '*.password', 'accessToken', '*.accessToken', 'JWT_SECRET'],
      censor: '[redacted]',
    },
  },
  pino.multistream([
    { level: env.LOG_LEVEL, stream: process.stdout },
    { level: env.LOG_LEVEL, stream: createWriteStream(logFile, { flags: 'a' }) },
  ])
);
