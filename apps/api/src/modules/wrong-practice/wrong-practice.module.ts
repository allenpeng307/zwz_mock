import { Module } from '@nestjs/common';
import { PrismaService } from '../../common/prisma.service';
import { WrongPracticeController } from './wrong-practice.controller';
import { WrongPracticeService } from './wrong-practice.service';

@Module({
  controllers: [WrongPracticeController],
  providers: [WrongPracticeService, PrismaService],
})
export class WrongPracticeModule {}
