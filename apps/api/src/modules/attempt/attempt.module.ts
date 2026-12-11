import { Module } from '@nestjs/common';
import { PrismaService } from '../../common/prisma.service';
import { AttemptAdminController } from './attempt-admin.controller';
import { AttemptController } from './attempt.controller';
import { AttemptService } from './attempt.service';

@Module({
  controllers: [AttemptController, AttemptAdminController],
  providers: [AttemptService, PrismaService],
})
export class AttemptModule {}
