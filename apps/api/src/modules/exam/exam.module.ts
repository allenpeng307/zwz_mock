import { Module } from '@nestjs/common';
import { PrismaService } from '../../common/prisma.service';
import { ExamBankService } from './exam-bank.service';
import { ExamEntryController } from './exam-entry.controller';
import { ExamEntryService } from './exam-entry.service';
import { ExamController } from './exam.controller';
import { ExamService } from './exam.service';

@Module({
  controllers: [ExamController, ExamEntryController],
  providers: [ExamService, ExamEntryService, ExamBankService, PrismaService],
})
export class ExamModule {}
