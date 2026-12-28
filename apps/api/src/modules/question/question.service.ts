import { Injectable } from '@nestjs/common';
import { Prisma, type Question } from '@satmock/db';
import {
  AnswerKeySchema,
  ChoiceSchema,
  type QuestionInput,
  type QuestionListItem,
  type QuestionListQuery,
  type QuestionListResponse,
  type QuestionRecord,
  type QuestionStatus,
  type QuestionTaxonomyResponse,
  type SkillDomain,
} from '@satmock/contracts';
import { z } from 'zod';
import { ApiException } from '../../common/api-error';
import { PrismaService } from '../../common/prisma.service';
import { sanitizeRichHtml, toPlainText } from '../../common/rich-text';
import { questionStatAccuracy } from '../attempt/attempt-aggregate';

const ChoicesSchema = z.array(ChoiceSchema).length(4);

function toRecord(row: Question): QuestionRecord {
  return {
    id: row.id,
    questionNo: row.questionNo,
    externalId: row.externalId,
    type: row.type,
    status: row.status,
    passageHtml: row.passageHtml,
    stemHtml: row.stemHtml,
    choices: ChoicesSchema.parse(row.choices),
    answerKey: AnswerKeySchema.parse(row.answerKey),
    explanationHtml: row.explanationHtml,
    skillDomain: row.skillDomain as SkillDomain,
    questionType: row.questionType,
    knowledgePoint: row.knowledgePoint,
    difficulty: row.difficulty,
    sourceNote: row.sourceNote,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toListItem(
  row: Question & {
    stat?: {
      exposureCount: number;
      correctCount: number;
      choiceACount: number;
      choiceBCount: number;
      choiceCCount: number;
      choiceDCount: number;
      medianTimeMs: number | null;
      computedAt: Date;
    } | null;
  }
): QuestionListItem {
  return {
    id: row.id,
    questionNo: row.questionNo,
    externalId: row.externalId,
    status: row.status,
    skillDomain: row.skillDomain as SkillDomain,
    questionType: row.questionType,
    knowledgePoint: row.knowledgePoint,
    difficulty: row.difficulty,
    sourceNote: row.sourceNote,
    passagePreview: (row.passagePlain ?? '').slice(0, 160),
    stemPreview: row.stemPlain.slice(0, 120),
    hasPassage: row.passageHtml !== null,
    stat: row.stat
      ? {
          questionId: row.id,
          exposureCount: row.stat.exposureCount,
          correctCount: row.stat.correctCount,
          accuracy: questionStatAccuracy(row.stat),
          medianTimeMs: row.stat.medianTimeMs,
          computedAt: row.stat.computedAt.toISOString(),
        }
      : null,
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class QuestionService {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: QuestionListQuery): Promise<QuestionListResponse> {
    const where: Prisma.QuestionWhereInput = {};
    if (query.status) where.status = query.status;
    if (query.skillDomain) where.skillDomain = query.skillDomain;
    if (query.questionType) where.questionType = query.questionType;
    if (query.knowledgePoint) where.knowledgePoint = query.knowledgePoint;
    if (query.difficulty) where.difficulty = query.difficulty;
    if (query.ids) {
      const ids = query.ids
        .split(',')
        .map((id) => id.trim())
        .filter((id) => id.length > 0);
      where.id = { in: ids };
    }
    if (query.keyword) {
      where.OR = [
        { questionNo: { contains: query.keyword, mode: 'insensitive' } },
        { stemPlain: { contains: query.keyword, mode: 'insensitive' } },
        { passagePlain: { contains: query.keyword, mode: 'insensitive' } },
        { questionType: { contains: query.keyword, mode: 'insensitive' } },
        { knowledgePoint: { contains: query.keyword, mode: 'insensitive' } },
        { externalId: { contains: query.keyword, mode: 'insensitive' } },
        {
          moduleQuestions: {
            some: {
              module: {
                section: {
                  exam: { title: { contains: query.keyword, mode: 'insensitive' } },
                },
              },
            },
          },
        },
        {
          sourceModule: {
            sourceExam: { title: { contains: query.keyword, mode: 'insensitive' } },
          },
        },
      ];
    }

    const sortBy = query.sortBy ?? 'createdAt';
    const sortOrder = query.sortOrder ?? 'desc';
    if (sortBy === 'accuracy') {
      const rows = await this.prisma.client.question.findMany({
        where,
        include: { stat: true },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      });
      const direction = sortOrder === 'asc' ? 1 : -1;
      const fallback = (
        left: (typeof rows)[number],
        right: (typeof rows)[number]
      ): number =>
        right.createdAt.getTime() - left.createdAt.getTime() || right.id.localeCompare(left.id);
      const sorted = [...rows].sort((left, right) => {
        const leftAccuracy = questionStatAccuracy(left.stat);
        const rightAccuracy = questionStatAccuracy(right.stat);
        if (leftAccuracy === null && rightAccuracy === null) return fallback(left, right);
        if (leftAccuracy === null) return 1;
        if (rightAccuracy === null) return -1;
        const diff = (leftAccuracy - rightAccuracy) * direction;
        return diff === 0 ? fallback(left, right) : diff;
      });
      const start = (query.page - 1) * query.pageSize;
      return {
        items: sorted.slice(start, start + query.pageSize).map(toListItem),
        total: sorted.length,
        page: query.page,
        pageSize: query.pageSize,
      };
    }

    const orderDirection = sortOrder === 'asc' ? 'asc' : 'desc';
    const [total, rows] = await this.prisma.client.$transaction([
      this.prisma.client.question.count({ where }),
      this.prisma.client.question.findMany({
        where,
        include: { stat: true },
        orderBy: [{ createdAt: orderDirection }, { id: orderDirection }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);

    return {
      items: rows.map(toListItem),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async taxonomy(): Promise<QuestionTaxonomyResponse> {
    const [types, points] = await Promise.all([
      this.prisma.client.question.findMany({
        where: { questionType: { not: null } },
        select: { questionType: true },
        distinct: ['questionType'],
        orderBy: { questionType: 'asc' },
      }),
      this.prisma.client.question.findMany({
        where: { knowledgePoint: { not: null } },
        select: { knowledgePoint: true },
        distinct: ['knowledgePoint'],
        orderBy: { knowledgePoint: 'asc' },
      }),
    ]);
    return {
      questionTypes: types
        .map((row) => row.questionType)
        .filter((value): value is string => value !== null && value !== ''),
      knowledgePoints: points
        .map((row) => row.knowledgePoint)
        .filter((value): value is string => value !== null && value !== ''),
    };
  }

  async detail(id: string): Promise<QuestionRecord> {
    const row = await this.prisma.client.question.findUnique({ where: { id } });
    if (!row) {
      throw new ApiException('NOT_FOUND', '题目不存在', 404);
    }
    return toRecord(row);
  }

  async create(input: QuestionInput, createdById: string): Promise<QuestionRecord> {
    const row = await this.prisma.client.question.create({
      data: { ...this.toData(input), createdById },
    });
    return toRecord(row);
  }

  async update(id: string, input: QuestionInput): Promise<QuestionRecord> {
    const existing = await this.prisma.client.question.findUnique({ where: { id } });
    if (!existing) {
      throw new ApiException('NOT_FOUND', '题目不存在', 404);
    }
    const row = await this.prisma.client.question.update({
      where: { id },
      data: this.toData(input),
    });
    return toRecord(row);
  }

  async updateStatus(id: string, status: QuestionStatus): Promise<QuestionRecord> {
    const existing = await this.prisma.client.question.findUnique({ where: { id } });
    if (!existing) {
      throw new ApiException('NOT_FOUND', '题目不存在', 404);
    }
    const row = await this.prisma.client.question.update({ where: { id }, data: { status } });
    return toRecord(row);
  }

  private toData(input: QuestionInput) {
    const passageHtml = input.passageHtml ? sanitizeRichHtml(input.passageHtml) : null;
    const stemHtml = sanitizeRichHtml(input.stemHtml);
    const choices = input.choices.map((choice) => ({
      key: choice.key,
      html: sanitizeRichHtml(choice.html),
    }));

    return {
      type: input.type,
      status: input.status,
      passageHtml,
      passagePlain: toPlainText(passageHtml),
      stemHtml,
      stemPlain: toPlainText(stemHtml),
      choices: choices as unknown as Prisma.InputJsonValue,
      answerKey: {
        type: 'single_choice',
        correct: input.answerKey.correct,
      } as unknown as Prisma.InputJsonValue,
      explanationHtml: input.explanationHtml ? sanitizeRichHtml(input.explanationHtml) : null,
      skillDomain: input.skillDomain,
      questionType: input.questionType ?? null,
      knowledgePoint: input.knowledgePoint ?? null,
      difficulty: input.difficulty ?? null,
      sourceNote: input.sourceNote ?? null,
    };
  }
}
