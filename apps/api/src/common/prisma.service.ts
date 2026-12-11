import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { prisma } from '@satmock/db';

@Injectable()
export class PrismaService implements OnModuleDestroy {
  readonly client = prisma;

  async ping(): Promise<void> {
    await prisma.$queryRaw`SELECT 1`;
  }

  async onModuleDestroy(): Promise<void> {
    await prisma.$disconnect();
  }
}
