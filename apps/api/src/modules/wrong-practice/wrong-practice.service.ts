import { Injectable } from '@nestjs/common';
import type { Prisma, WrongQuestionPractice } from '@satmock/db';
import {
  AttemptSnapshotSchema,
  SaveWrongPracticeProgressResponseSchema,
  WrongPracticeAnswerSchema,
  WrongPracticeResultSchema,
  WrongPracticeSessionSchema,
  type AttemptSnapshot,
  type QuestionForStudent,
  type SaveWrongPracticeProgressRequest,
  type SaveWrongPracticeProgressResponse,
  type SubmitWrongPracticeRequest,
  type WrongPracticeAnswer,
  type WrongPracticeResult,
  type WrongPracticeSession,
} from '@satmock/contracts';
import { z } from 'zod';
import { ApiException } from '../../common/api-error';
import { PrismaService } from '../../common/prisma.service';
import { toPlainText } from '../../common/rich-text';
import {
  buildWrongPracticeSnapshot,
  wrongQuestionIdsOf,
} from '../attempt/wrong-question-utils';

const StoredAnswersSchema = z.array(WrongPracticeAnswerSchema);

type SourceAttemptWithExam = {
  id: string;
  studentId: string;
  status: string;
  snapshot: unknown;
  answers: { questionId: string; choiceKey: string | null }[];
  exam: {
    title: string;
    code: string | null;
    reportPublishedAt: Date | null;
    showResult: boolean;
  };
};

type LoadedPractice = {
  practice: WrongQuestionPractice;
  attempt: { examId: string; exam: { title: string; code: string | null } };
};

function orderedQuestionIds(snapshot: AttemptSnapshot): string[] {
  return [
    ...new Set(
      snapshot.sections.flatMap((section) =>
        section.modules.flatMap((module) => module.questionIds)
      )
    ),
  ];
}

@Injectable()
export class WrongPracticeService {
  constructor(private readonly prisma: PrismaService) {}

  async start(studentId: string, sourceAttemptId: string): Promise<WrongPracticeSession> {
    const attempt = await this.loadSourceAttempt(sourceAttemptId);
    if (attempt.studentId !== studentId) {
      throw new ApiException('ROLE_FORBIDDEN', '不能访问其他学生的答卷', 403);
    }
    if (attempt.status === 'IN_PROGRESS') {
      throw new ApiException('VALIDATION_FAILED', '答卷尚未提交，完成本次套卷后才能重做错题', 409);
    }
    if (attempt.status !== 'SUBMITTED') {
      throw new ApiException('ATTEMPT_VOIDED', '本次答卷已作废，不能重做错题', 409);
    }
    if (attempt.exam.reportPublishedAt === null || !attempt.exam.showResult) {
      throw new ApiException('ROLE_FORBIDDEN', '老师尚未公布本次套卷结果，不能重做错题', 403);
    }

    const snapshot = AttemptSnapshotSchema.parse(attempt.snapshot);
    const answerByQuestion = new Map(
      attempt.answers.map((answer) => [answer.questionId, answer.choiceKey])
    );
    const wrongIds = wrongQuestionIdsOf(snapshot, answerByQuestion);
    if (wrongIds.length === 0) {
      throw new ApiException('VALIDATION_FAILED', '本次套卷没有错题', 400);
    }

    const notes = await this.prisma.client.wrongQuestionNote.findMany({
      where: { attemptId: sourceAttemptId, questionId: { in: wrongIds } },
      select: { questionId: true, contentHtml: true },
    });
    const analyzedIds = new Set(
      notes
        .filter((note) => toPlainText(note.contentHtml).length > 0)
        .map((note) => note.questionId)
    );
    const remaining = wrongIds.filter((questionId) => !analyzedIds.has(questionId)).length;
    if (remaining > 0) {
      throw new ApiException(
        'VALIDATION_FAILED',
        `还有 ${remaining} 道错题尚未完成错题分析，完成全部错题分析后才能重做错题`,
        409
      );
    }

    const existing = await this.prisma.client.wrongQuestionPractice.findFirst({
      where: { studentId, sourceAttemptId, status: 'IN_PROGRESS' },
      orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
    });
    if (existing) {
      return this.toSession(existing, attempt);
    }

    const practiceSnapshot = buildWrongPracticeSnapshot(snapshot, wrongIds);
    const created = await this.prisma.client.wrongQuestionPractice.create({
      data: {
        studentId,
        sourceAttemptId,
        snapshot: practiceSnapshot as unknown as Prisma.InputJsonValue,
        answers: [] as unknown as Prisma.InputJsonValue,
        questionCount: wrongIds.length,
      },
    });
    return this.toSession(created, attempt);
  }

  async session(studentId: string, practiceId: string): Promise<WrongPracticeSession> {
    const loaded = await this.loadPractice(studentId, practiceId);
    return this.toSession(loaded.practice, loaded.attempt);
  }

  async saveProgress(
    studentId: string,
    practiceId: string,
    dto: SaveWrongPracticeProgressRequest
  ): Promise<SaveWrongPracticeProgressResponse> {
    const loaded = await this.loadPractice(studentId, practiceId);
    if (loaded.practice.status === 'SUBMITTED') {
      throw new ApiException('ALREADY_SUBMITTED', '本次错题练习已经提交', 409);
    }
    const snapshot = AttemptSnapshotSchema.parse(loaded.practice.snapshot);
    const normalized = this.normalizeAnswers(snapshot, dto.answers);
    const updated = await this.prisma.client.wrongQuestionPractice.update({
      where: { id: practiceId },
      data: { answers: normalized as unknown as Prisma.InputJsonValue },
    });
    return SaveWrongPracticeProgressResponseSchema.parse({
      saved: true,
      updatedAt: updated.updatedAt.toISOString(),
    });
  }

  async submit(
    studentId: string,
    practiceId: string,
    dto: SubmitWrongPracticeRequest
  ): Promise<WrongPracticeResult> {
    const loaded = await this.loadPractice(studentId, practiceId);
    if (loaded.practice.status === 'SUBMITTED') {
      return this.toResult(loaded.practice, loaded.attempt);
    }
    const snapshot = AttemptSnapshotSchema.parse(loaded.practice.snapshot);
    const normalized = this.normalizeAnswers(snapshot, dto.answers);
    const answerMap = new Map(
      normalized.map((answer) => [answer.questionId, answer.choiceKey])
    );
    const questionIds = orderedQuestionIds(snapshot);
    const correctCount = questionIds.filter((questionId) => {
      const question = snapshot.questions[questionId];
      return question !== undefined && answerMap.get(questionId) === question.correct;
    }).length;
    const updated = await this.prisma.client.wrongQuestionPractice.update({
      where: { id: practiceId },
      data: {
        status: 'SUBMITTED',
        answers: normalized as unknown as Prisma.InputJsonValue,
        correctCount,
        submittedAt: new Date(),
      },
    });
    return this.toResult(updated, loaded.attempt);
  }

  async result(studentId: string, practiceId: string): Promise<WrongPracticeResult> {
    const loaded = await this.loadPractice(studentId, practiceId);
    if (loaded.practice.status !== 'SUBMITTED') {
      throw new ApiException('VALIDATION_FAILED', '本次错题练习尚未提交', 409);
    }
    return this.toResult(loaded.practice, loaded.attempt);
  }

  private async loadSourceAttempt(attemptId: string): Promise<SourceAttemptWithExam> {
    const attempt = await this.prisma.client.attempt.findUnique({
      where: { id: attemptId },
      select: {
        id: true,
        studentId: true,
        status: true,
        snapshot: true,
        answers: { select: { questionId: true, choiceKey: true } },
        exam: {
          select: { title: true, code: true, reportPublishedAt: true, showResult: true },
        },
      },
    });
    if (!attempt) {
      throw new ApiException('NOT_FOUND', '答卷不存在', 404);
    }
    return attempt;
  }

  private async loadPractice(studentId: string, practiceId: string): Promise<LoadedPractice> {
    const practice = await this.prisma.client.wrongQuestionPractice.findUnique({
      where: { id: practiceId },
      include: {
        sourceAttempt: {
          select: {
            examId: true,
            exam: { select: { title: true, code: true } },
          },
        },
      },
    });
    if (!practice) {
      throw new ApiException('NOT_FOUND', '错题练习不存在', 404);
    }
    if (practice.studentId !== studentId) {
      throw new ApiException('ROLE_FORBIDDEN', '不能访问其他学生的错题练习', 403);
    }
    return {
      practice,
      attempt: {
        examId: practice.sourceAttempt.examId,
        exam: practice.sourceAttempt.exam,
      },
    };
  }

  private normalizeAnswers(
    snapshot: AttemptSnapshot,
    answers: WrongPracticeAnswer[]
  ): WrongPracticeAnswer[] {
    const allowed = new Set(orderedQuestionIds(snapshot));
    const answerMap = new Map<string, WrongPracticeAnswer['choiceKey']>();
    for (const answer of answers) {
      if (!allowed.has(answer.questionId)) {
        throw new ApiException('VALIDATION_FAILED', '题目不属于本次错题练习', 400);
      }
      if (answer.choiceKey !== null) {
        answerMap.set(answer.questionId, answer.choiceKey);
      }
    }
    return orderedQuestionIds(snapshot).flatMap((questionId) => {
      const choiceKey = answerMap.get(questionId);
      return choiceKey === undefined ? [] : [{ questionId, choiceKey }];
    });
  }

  private toSession(
    practice: WrongQuestionPractice,
    attempt: { exam: { title: string; code: string | null } }
  ): WrongPracticeSession {
    const snapshot = AttemptSnapshotSchema.parse(practice.snapshot);
    const questions: Record<string, QuestionForStudent> = {};
    for (const [questionId, question] of Object.entries(snapshot.questions)) {
      questions[questionId] = {
        id: question.id,
        type: question.type,
        passageHtml: question.passageHtml,
        stemHtml: question.stemHtml,
        choices: question.choices,
      };
    }
    return WrongPracticeSessionSchema.parse({
      id: practice.id,
      sourceAttemptId: practice.sourceAttemptId,
      examTitle: attempt.exam.title,
      examCode: attempt.exam.code,
      status: practice.status,
      startedAt: practice.startedAt.toISOString(),
      submittedAt: practice.submittedAt?.toISOString() ?? null,
      questionCount: practice.questionCount,
      sections: snapshot.sections,
      questions,
      answers: StoredAnswersSchema.parse(practice.answers),
    });
  }

  private async toResult(
    practice: WrongQuestionPractice,
    attempt: { exam: { title: string; code: string | null } }
  ): Promise<WrongPracticeResult> {
    if (practice.submittedAt === null) {
      throw new Error('已提交的错题练习缺少提交时间');
    }
    const snapshot = AttemptSnapshotSchema.parse(practice.snapshot);
    const questionIds = orderedQuestionIds(snapshot);
    const answers = StoredAnswersSchema.parse(practice.answers);
    const answerByQuestion = new Map(
      answers.map((answer) => [answer.questionId, answer.choiceKey])
    );
    const metaRows = await this.prisma.client.question.findMany({
      where: { id: { in: questionIds } },
      select: { id: true, questionNo: true },
    });
    const questionNoById = new Map(metaRows.map((row) => [row.id, row.questionNo]));
    const questions = questionIds.map((questionId, index) => {
      const question = snapshot.questions[questionId];
      if (!question) {
        throw new Error(`错题练习快照缺少题目 ${questionId}`);
      }
      const myChoiceKey = answerByQuestion.get(questionId) ?? null;
      return {
        questionId,
        questionNo: questionNoById.get(questionId) ?? '',
        orderIndex: index + 1,
        passageHtml: question.passageHtml,
        stemHtml: question.stemHtml,
        choices: question.choices,
        correctChoiceKey: question.correct,
        myChoiceKey,
        explanationHtml: question.explanationHtml,
        isCorrect: myChoiceKey === question.correct,
      };
    });
    const correctCount = questions.filter((question) => question.isCorrect).length;
    return WrongPracticeResultSchema.parse({
      practiceId: practice.id,
      sourceAttemptId: practice.sourceAttemptId,
      examTitle: attempt.exam.title,
      examCode: attempt.exam.code,
      startedAt: practice.startedAt.toISOString(),
      submittedAt: practice.submittedAt.toISOString(),
      questionCount: questions.length,
      correctCount,
      wrongCount: questions.length - correctCount,
      questions,
    });
  }
}
