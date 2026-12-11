import { Controller, Get } from '@nestjs/common';
import type { HealthResponse } from '@satmock/contracts';
import { Public } from '../../common/auth-context';
import { env } from '../../common/env';
import { PrismaService } from '../../common/prisma.service';
import { REPORT_FOOTER_TEXT } from '../../common/report-footer';

const STARTED_AT_MS = Date.now();

@Controller()
export class SystemController {
  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @Get('health')
  async health(): Promise<HealthResponse> {
    await this.prisma.ping();
    return {
      ok: true,
      db: 'up',
      version: '0.1.0',
      uptimeSec: Math.floor((Date.now() - STARTED_AT_MS) / 1000),
    };
  }

  @Public()
  @Get('client/manifest')
  manifest() {
    return {
      latestVersion: '0.1.0',
      minSupportedVersion: '0.1.0',
      downloadUrl: null,
      notes: '开发阶段，客户端由浏览器直接打开',
    };
  }

  @Public()
  @Get('config/public')
  publicConfig() {
    return {
      environment: env.NODE_ENV,
      reportFooterText: REPORT_FOOTER_TEXT,
    };
  }
}
