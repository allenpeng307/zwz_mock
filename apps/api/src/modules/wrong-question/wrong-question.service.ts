import { Injectable } from '@nestjs/common';
import {
  AttemptSnapshotSchema,
  CHOICE_KEYS,
  WrongQuestionAnalysisSchema,
  WrongQuestionListResponseSchema,
  type AttemptSnapshot,
  type ChoiceKey,
  type SaveWrongQuestionAnalysisRequest,
  type WrongQuestionAnalysis,
  type WrongQuestionListQuery,
  type WrongQuestionListResponse,
  type WrongQuestionListItem,
} from '@satmock/contracts';
import { ApiException } from '../../common/api-error';
import { PrismaService } from '../../common/prisma.service';
import { sanitizeRichHtml, toPlainText } from '../../common/rich-text';
import { flattenSnapshotQuestions, resolveTaxonomy } from '../attempt/attempt-report';

type InternalWrongQuestion = WrongQuestionListItem & {
  submittedAtMs: number;
  stemPlain: string;
  passagePlain: string;
};

type PreparedAttempt = {
  attempt: {
    id: string;
    examId: string;
    submittedAt: Date | null;
    exam: {
      id: string;
      title: string;
      code: string | null;
      showCorrectAnswer: boolean;
    };
  };
  snapshot: AttemptSnapshot;
  flat: ReturnType<typeof flattenSnapshotQuestions>;
  answerByQuestion: Map<string, string | null>;
};

function toChoiceKey(value: string | null): ChoiceKey | null {
  return value !== null && (CHOICE_KEYS as readonly string[]).includes(value)
    ? (value as ChoiceKey)
    : null;
}

@Injectable()
export class WrongQuestionService {
  constructor(private readonly prisma: PrismaService) {}

  async list(
    studentId: string,
    query: WrongQuestionListQuery
  ): Promise<WrongQuestionListResponse> {
    const attempts = await this.prisma.client.attempt.findMany({
      where: {
        studentId,
        status: 'SUBMITTED',
        exam: { reportPublishedAt: { not: null }, showResult: true },
      },
      select: {
        id: true,
        examId: true,
        submittedAt: true,
        snapshot: true,
        exam: {
          select: { id: true, title: true, code: true, showCorrectAnswer: true },
        },
        answers: { select: { questionId: true, choiceKey: true } },
      },
      orderBy: [{ submittedAt: 'desc' }, { id: 'desc' }],
    });

    const prepared: PreparedAttempt[] = attempts.map((attempt) => {
      const snapshot = AttemptSnapshotSchema.parse(attempt.snapshot);
      return {
        attempt,
        snapshot,
        flat: flattenSnapshotQuestions(snapshot),
        answerByQuestion: new Map(
          attempt.answers.map((answer) => [answer.questionId, answer.choiceKey])
        ),
      };
    });

    const attemptIds = attempts.map((attempt) => attempt.id);
    const questionIds = [
      ...new Set(
        prepared.flatMap((entry) => entry.flat.map((item) => item.questionId))
      ),
    ];
    const [notes, metas] = await Promise.all([
      attemptIds.length > 0
        ? this.prisma.client.wrongQuestionNote.findMany({
            where: { attemptId: { in: attemptIds } },
            select: {
              attemptId: true,
              questionId: true,
              contentHtml: true,
              updatedAt: true,
            },
          })
        : Promise.resolve([]),
      questionIds.length > 0
        ? this.prisma.client.question.findMany({
            where: { id: { in: questionIds } },
            select: { id: true, questionNo: true, sourceNote: true },
          })
        : Promise.resolve([]),
    ]);
    const noteByKey = new Map(
      notes.map((note) => [`${note.attemptId}:${note.questionId}`, note])
    );
    const sourceNoteById = new Map(metas.map((row) => [row.id, row.sourceNote]));
    const questionNoById = new Map(metas.map((row) => [row.id, row.questionNo]));

    const allItems: InternalWrongQuestion[] = [];
    for (const entry of prepared) {
      const { attempt, snapshot, flat, answerByQuestion } = entry;
      const seen = new Set<string>();
      for (const item of flat) {
        if (seen.has(item.questionId)) continue;
        seen.add(item.questionId);
        const question = snapshot.questions[item.questionId];
        if (!question) {
          throw new Error(`答卷快照缺少题目 ${item.questionId}`);
        }
        const myChoiceKey = toChoiceKey(answerByQuestion.get(item.questionId) ?? null);
        if (myChoiceKey === question.correct) continue;

        const note = noteByKey.get(`${attempt.id}:${item.questionId}`);
        const analysisHtml =
          note && toPlainText(note.contentHtml).length > 0 ? note.contentHtml : null;
        const taxonomy = resolveTaxonomy(question);
        const submittedAtMs = attempt.submittedAt?.getTime() ?? 0;

        allItems.push({
          attemptId: attempt.id,
          questionId: item.questionId,
          questionNo: questionNoById.get(item.questionId) ?? '',
          examId: attempt.exam.id,
          examTitle: attempt.exam.title,
          examCode: attempt.exam.code,
          submittedAt: attempt.submittedAt?.toISOString() ?? null,
          moduleTitle: item.moduleTitle,
          orderIndex: item.orderIndex,
          passageHtml: question.passageHtml,
          stemHtml: question.stemHtml,
          choices: question.choices,
          myChoiceKey,
          correctChoiceKey: attempt.exam.showCorrectAnswer ? question.correct : null,
          questionType: taxonomy.questionType,
          knowledgePoint: taxonomy.knowledgePoint,
          sourceNote: sourceNoteById.get(item.questionId) ?? null,
          analysisHtml,
          analyzed: analysisHtml !== null,
          analysisUpdatedAt: note?.updatedAt.toISOString() ?? null,
          submittedAtMs,
          stemPlain: toPlainText(question.stemHtml),
          passagePlain: toPlainText(question.passageHtml),
        });
      }
    }

    const examsMap = new Map<string, string>();
    const questionTypes = new Set<string>();
    const knowledgePoints = new Set<string>();
    for (const item of allItems) {
      if (!examsMap.has(item.examId)) examsMap.set(item.examId, item.examTitle);
      if (item.questionType) questionTypes.add(item.questionType);
      if (item.knowledgePoint) knowledgePoints.add(item.knowledgePoint);
    }
    const facets = {
      exams: [...examsMap.entries()].map(([examId, title]) => ({ examId, title })),
      questionTypes: [...questionTypes].sort((left, right) =>
        left.localeCompare(right, 'zh-CN')
      ),
      knowledgePoints: [...knowledgePoints].sort((left, right) =>
        left.localeCompare(right, 'zh-CN')
      ),
    };

    const keyword = query.keyword?.trim().toLowerCase();
    const filtered = allItems.filter((item) => {
      if (query.status === 'analyzed' && !item.analyzed) return false;
      if (query.status === 'unanalyzed' && item.analyzed) return false;
      if (query.examId && item.examId !== query.examId) return false;
      if (query.questionType && item.questionType !== query.questionType) return false;
      if (query.knowledgePoint && item.knowledgePoint !== query.knowledgePoint) return false;
      if (!keyword) return true;
      return [
        item.questionNo,
        item.examTitle,
        item.examCode ?? '',
        item.moduleTitle,
        item.stemPlain,
        item.passagePlain,
        item.sourceNote ?? '',
        item.questionType ?? '',
        item.knowledgePoint ?? '',
      ].some((value) => value.toLowerCase().includes(keyword));
    });

    const direction = query.sortOrder === 'asc' ? 1 : -1;
    const sortBy = query.sortBy ?? 'submittedAt';
    const sorted = [...filtered].sort((left, right) => {
      let primary = 0;
      if (sortBy === 'submittedAt') {
        primary = left.submittedAtMs - right.submittedAtMs;
      } else if (sortBy === 'examTitle') {
        primary = left.examTitle.localeCompare(right.examTitle, 'zh-CN');
      } else if (sortBy === 'questionOrder') {
        primary =
          left.orderIndex - right.orderIndex ||
          left.moduleTitle.localeCompare(right.moduleTitle, 'zh-CN');
      } else if (sortBy === 'analysisStatus') {
        primary = Number(left.analyzed) - Number(right.analyzed);
      }
      if (primary !== 0) return primary * direction;
      return (
        right.submittedAtMs - left.submittedAtMs ||
        left.examTitle.localeCompare(right.examTitle, 'zh-CN') ||
        left.questionId.localeCompare(right.questionId)
      );
    });

    const total = sorted.length;
    const start = (query.page - 1) * query.pageSize;
    const items: WrongQuestionListItem[] = sorted
      .slice(start, start + query.pageSize)
      .map((item) => ({
        attemptId: item.attemptId,
        questionId: item.questionId,
        questionNo: item.questionNo,
        examId: item.examId,
        examTitle: item.examTitle,
        examCode: item.examCode,
        submittedAt: item.submittedAt,
        moduleTitle: item.moduleTitle,
        orderIndex: item.orderIndex,
        passageHtml: item.passageHtml,
        stemHtml: item.stemHtml,
        choices: item.choices,
        myChoiceKey: item.myChoiceKey,
        correctChoiceKey: item.correctChoiceKey,
        questionType: item.questionType,
        knowledgePoint: item.knowledgePoint,
        sourceNote: item.sourceNote,
        analysisHtml: item.analysisHtml,
        analyzed: item.analyzed,
        analysisUpdatedAt: item.analysisUpdatedAt,
      }));

    return WrongQuestionListResponseSchema.parse({
      items,
      total,
      page: query.page,
      pageSize: query.pageSize,
      facets,
    });
  }

  async getAnalysis(
    studentId: string,
    attemptId: string,
    questionId: string
  ): Promise<WrongQuestionAnalysis> {
    await this.assertWrongQuestionAccess(studentId, attemptId, questionId);
    const note = await this.prisma.client.wrongQuestionNote.findUnique({
      where: { attemptId_questionId: { attemptId, questionId } },
    });
    const contentHtml = note?.contentHtml ?? '';
    return WrongQuestionAnalysisSchema.parse({
      attemptId,
      questionId,
      contentHtml,
      analyzed: toPlainText(contentHtml).length > 0,
      updatedAt: note?.updatedAt.toISOString() ?? null,
    });
  }

  async saveAnalysis(
    studentId: string,
    attemptId: string,
    questionId: string,
    dto: SaveWrongQuestionAnalysisRequest
  ): Promise<WrongQuestionAnalysis> {
    await this.assertWrongQuestionAccess(studentId, attemptId, questionId);
    const sanitized = sanitizeRichHtml(dto.contentHtml).trim();
    if (toPlainText(sanitized).length === 0) {
      await this.prisma.client.wrongQuestionNote.deleteMany({
        where: { attemptId, questionId },
      });
      return WrongQuestionAnalysisSchema.parse({
        attemptId,
        questionId,
        contentHtml: '',
        analyzed: false,
        updatedAt: null,
      });
    }
    if (sanitized.length > 20000) {
      throw new ApiException('VALIDATION_FAILED', '错题分析内容过长', 400);
    }
    const note = await this.prisma.client.wrongQuestionNote.upsert({
      where: { attemptId_questionId: { attemptId, questionId } },
      create: { attemptId, questionId, contentHtml: sanitized },
      update: { contentHtml: sanitized },
    });
    return WrongQuestionAnalysisSchema.parse({
      attemptId,
      questionId,
      contentHtml: note.contentHtml,
      analyzed: true,
      updatedAt: note.updatedAt.toISOString(),
    });
  }

  private async assertWrongQuestionAccess(
    studentId: string,
    attemptId: string,
    questionId: string
  ): Promise<void> {
    const attempt = await this.prisma.client.attempt.findUnique({
      where: { id: attemptId },
      select: {
        studentId: true,
        status: true,
        snapshot: true,
        exam: { select: { reportPublishedAt: true, showResult: true } },
        answers: { where: { questionId }, select: { choiceKey: true } },
      },
    });
    if (!attempt) {
      throw new ApiException('NOT_FOUND', '答卷不存在', 404);
    }
    if (attempt.studentId !== studentId) {
      throw new ApiException('ROLE_FORBIDDEN', '不能访问其他学生的答卷', 403);
    }
    if (attempt.status === 'VOID') {
      throw new ApiException('ATTEMPT_VOIDED', '本次答卷已作废', 409);
    }
    if (attempt.status !== 'SUBMITTED') {
      throw new ApiException('VALIDATION_FAILED', '答卷尚未提交', 409);
    }
    if (attempt.exam.reportPublishedAt === null || !attempt.exam.showResult) {
      throw new ApiException('ROLE_FORBIDDEN', '报告尚未发布', 403);
    }
    const snapshot = AttemptSnapshotSchema.parse(attempt.snapshot);
    const question = snapshot.questions[questionId];
    if (!question) {
      throw new ApiException('NOT_FOUND', '题目不属于本套答卷', 404);
    }
    const myChoice = attempt.answers[0]?.choiceKey ?? null;
    if (myChoice === question.correct) {
      throw new ApiException('VALIDATION_FAILED', '该题不是错题', 400);
    }
  }
}
