import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';

function findEnvFile(startDirectory: string): string | null {
  let directory = resolve(startDirectory);
  for (let depth = 0; depth < 6; depth += 1) {
    const candidate = join(directory, '.env');
    if (existsSync(candidate)) return candidate;
    const parent = dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  return null;
}

const envFile = findEnvFile(process.cwd());
if (envFile) {
  loadDotenv({ path: envFile });
}

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(16),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).max(86400).default(1800),
  LOG_DIR: z.string().min(1).default('logs'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  QUESTION_IMAGE_DIR: z.string().min(1).default('data/uploads/question-images'),
});

export const env = EnvSchema.parse(process.env);

// 图片目录相对 .env 所在的项目根目录解析，API 从 apps/api 启动时也能找到导入工具写入的同一份文件
export const projectRoot = envFile ? dirname(envFile) : process.cwd();
export const questionImageDir = resolve(projectRoot, env.QUESTION_IMAGE_DIR);
