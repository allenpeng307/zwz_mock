import 'reflect-metadata';
import { mkdirSync } from 'node:fs';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { AppModule } from './app.module';
import { env, questionImageDir } from './common/env';
import { logger } from './common/logger';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: false });
  app.setGlobalPrefix('api');
  app.enableCors({ origin: true, exposedHeaders: ['x-access-token'] });
  app.enableShutdownHooks();

  // 题目图片按内容哈希命名，内容不会变，因此可以长期缓存
  mkdirSync(questionImageDir, { recursive: true });
  app.useStaticAssets(questionImageDir, {
    prefix: '/api/static/question-images/',
    maxAge: '365d',
    immutable: true,
  });

  app.use((request: Request, response: Response, next: NextFunction) => {
    const startedAt = Date.now();
    response.on('finish', () => {
      logger.info(
        {
          method: request.method,
          url: request.originalUrl,
          status: response.statusCode,
          durationMs: Date.now() - startedAt,
        },
        'request'
      );
    });
    next();
  });

  await app.listen(env.PORT, '0.0.0.0');
  logger.info({ port: env.PORT, mode: env.NODE_ENV }, 'api started');
}

bootstrap().catch((error: unknown) => {
  logger.fatal({ err: error }, 'api failed to start');
  process.exit(1);
});
