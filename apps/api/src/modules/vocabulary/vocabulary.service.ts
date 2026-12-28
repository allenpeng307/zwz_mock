import { Injectable } from '@nestjs/common';
import {
  SaveRosterVocabularyEntryResponseSchema,
  VocabularyEntryListResponseSchema,
  VocabularyEntrySchema,
  type SaveRosterVocabularyEntryRequest,
  type SaveRosterVocabularyEntryResponse,
  type SaveVocabularyEntryRequest,
  type VocabularyEntry,
  type VocabularyEntryListQuery,
  type VocabularyEntryListResponse,
} from '@satmock/contracts';
import { ApiException } from '../../common/api-error';
import { PrismaService } from '../../common/prisma.service';

function nullableText(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function buildEntryData(dto: SaveVocabularyEntryRequest) {
  return {
    word: dto.word.trim(),
    definition: dto.definition.trim(),
    sentence: dto.sentence.trim(),
    phonetic: nullableText(dto.phonetic),
    prototype: nullableText(dto.prototype),
    sourceExamTitle: nullableText(dto.sourceExamTitle),
    sourceModuleTitle: nullableText(dto.sourceModuleTitle),
    sourceAttemptId: nullableText(dto.sourceAttemptId),
    sourceQuestionId: nullableText(dto.sourceQuestionId),
  };
}

function toVocabularyEntry(entry: {
  id: string;
  word: string;
  phonetic: string | null;
  prototype: string | null;
  definition: string;
  sentence: string;
  sourceExamTitle: string | null;
  sourceModuleTitle: string | null;
  sourceAttemptId: string | null;
  sourceQuestionId: string | null;
  createdAt: Date;
}): VocabularyEntry {
  return VocabularyEntrySchema.parse({
    id: entry.id,
    word: entry.word,
    phonetic: entry.phonetic,
    prototype: entry.prototype,
    definition: entry.definition,
    sentence: entry.sentence,
    sourceExamTitle: entry.sourceExamTitle,
    sourceModuleTitle: entry.sourceModuleTitle,
    sourceAttemptId: entry.sourceAttemptId,
    sourceQuestionId: entry.sourceQuestionId,
    createdAt: entry.createdAt.toISOString(),
  });
}

@Injectable()
export class VocabularyService {
  constructor(private readonly prisma: PrismaService) {}

  async list(
    studentId: string,
    query: VocabularyEntryListQuery
  ): Promise<VocabularyEntryListResponse> {
    const where = { studentId };
    const [total, rows] = await Promise.all([
      this.prisma.client.vocabularyEntry.count({ where }),
      this.prisma.client.vocabularyEntry.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return VocabularyEntryListResponseSchema.parse({
      items: rows.map(toVocabularyEntry),
      total,
      page: query.page,
      pageSize: query.pageSize,
    });
  }

  async create(
    studentId: string,
    dto: SaveVocabularyEntryRequest
  ): Promise<VocabularyEntry> {
    const data = buildEntryData(dto);
    const existing = await this.prisma.client.vocabularyEntry.findFirst({
      where: {
        studentId,
        word: data.word,
        definition: data.definition,
        sentence: data.sentence,
      },
    });
    if (existing) return toVocabularyEntry(existing);

    const created = await this.prisma.client.vocabularyEntry.create({
      data: { studentId, ...data },
    });
    return toVocabularyEntry(created);
  }

  async createForRoster(
    attemptId: string,
    dto: SaveRosterVocabularyEntryRequest
  ): Promise<SaveRosterVocabularyEntryResponse> {
    const attempt = await this.prisma.client.attempt.findUnique({
      where: { id: attemptId },
      select: { examId: true, exam: { select: { title: true } } },
    });
    if (!attempt) {
      throw new ApiException('NOT_FOUND', '答卷不存在', 404);
    }
    const roster = await this.prisma.client.examRoster.findMany({
      where: { examId: attempt.examId },
      select: { studentId: true },
    });
    const studentIds = [...new Set(roster.map((row) => row.studentId))];
    if (studentIds.length === 0) {
      throw new ApiException('VALIDATION_FAILED', '当前应考名单为空，无法保存到学生单词本', 400);
    }
    const data = buildEntryData(dto);
    const existing = await this.prisma.client.vocabularyEntry.findMany({
      where: {
        studentId: { in: studentIds },
        word: data.word,
        definition: data.definition,
        sentence: data.sentence,
      },
      select: { studentId: true },
    });
    const existingIds = new Set(existing.map((row) => row.studentId));
    const pendingIds = studentIds.filter((studentId) => !existingIds.has(studentId));
    if (pendingIds.length > 0) {
      await this.prisma.client.vocabularyEntry.createMany({
        data: pendingIds.map((studentId) => ({
          ...data,
          studentId,
          sourceExamTitle: attempt.exam.title,
          sourceAttemptId: attemptId,
        })),
      });
    }
    return SaveRosterVocabularyEntryResponseSchema.parse({
      studentCount: studentIds.length,
      createdCount: pendingIds.length,
      alreadyCount: studentIds.length - pendingIds.length,
    });
  }
}
