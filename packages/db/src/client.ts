import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { config as loadDotenv } from 'dotenv';
import { PrismaClient } from '@prisma/client';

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

if (!process.env.DATABASE_URL) {
  const envFile = findEnvFile(process.cwd());
  if (!envFile) {
    throw new Error('未找到 .env 文件，无法读取 DATABASE_URL');
  }
  loadDotenv({ path: envFile });
}

export const prisma = new PrismaClient();
