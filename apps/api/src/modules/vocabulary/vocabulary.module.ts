import { Module } from '@nestjs/common';
import { PrismaService } from '../../common/prisma.service';
import { VocabularyController } from './vocabulary.controller';
import { VocabularyService } from './vocabulary.service';

@Module({
  controllers: [VocabularyController],
  providers: [VocabularyService, PrismaService],
})
export class VocabularyModule {}
