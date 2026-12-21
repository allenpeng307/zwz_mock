import { Module } from '@nestjs/common';
import { PrismaService } from '../../common/prisma.service';
import { WrongQuestionController } from './wrong-question.controller';
import { WrongQuestionService } from './wrong-question.service';

@Module({
  controllers: [WrongQuestionController],
  providers: [WrongQuestionService, PrismaService],
})
export class WrongQuestionModule {}
