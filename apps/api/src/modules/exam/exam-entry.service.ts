import { Injectable } from '@nestjs/common';
import { Prisma } from '@satmock/db';
import {
  AnswerKeySchema,
  AttemptSnapshotSchema,
  ChoiceSchema,
  type AttemptSnapshot,
  type ExamEntryPreview,
  type JoinResponse,
  type SkillDomain,
  type SnapshotQuestion,
} from '@satmock/contracts';
import { z } from 'zod';
import { ApiException } from '../../common/api-error';
import { PrismaService } from '../../common/prisma.service';
import { normalizeExamCode } from './exam-code';

const ChoicesSchema = z.array(ChoiceSchema).length(4);

const ENTRY_INCLUDE = {
  sections: {
    include: {
      modules: { include: { questions: { select: { id: true } } } },
    },
  },
} satisfies Prisma.ExamInclude;

type EntryRow = Prisma.ExamGetPayload<{ include: typeof ENTRY_INCLUDE }>;

type JoinGate = {
  archived: boolean;
  examReady: boolean;
  inRoster: boolean;
  attemptStatus: string | null;
};

function joinBlockReason(gate: JoinGate): string | null {
  if (gate.archived) return '本套题已归档，请联系老师';
  if (!gate.examReady) return '套题尚未就绪，暂时不能开始考试';
  if (!gate.inRoster) return '你不在本套题的应考名单中';
  if (gate.attemptStatus === 'SUBMITTED') return '你已提交本套答卷';
  if (gate.attemptStatus === 'VOID') return '本次答卷已作废';
  return null;
}

@Injectable()
export class ExamEntryService {
  constructor(private readonly prisma: PrismaService) {}

  // 入场资格来自两种应考名单：直接加入的个人，或套题所挂班级里的当前成员
  private async isInRoster(examId: string, studentId: string): Promise<boolean> {
    const [direct, viaClass] = await Promise.all([
      this.prisma.client.examRoster.findUnique({
        where: { examId_studentId: { examId, studentId } },
        select: { studentId: true },
      }),
      this.prisma.client.classMember.findFirst({
        where: {
          studentId,
          classGroup: { exams: { some: { examId } } },
        },
        select: { classId: true },
      }),
    ]);
    return direct !== null || viaClass !== null;
  }

  async preview(code: string, studentId: string): Promise<ExamEntryPreview> {
    const exam = await this.findByCode(code);
    const [inRoster, attempt] = await Promise.all([
      this.isInRoster(exam.id, studentId),
      this.prisma.client.attempt.findUnique({
        where: { examId_studentId: { examId: exam.id, studentId } },
        select: { id: true, status: true },
      }),
    ]);

    const modules = exam.sections.flatMap((section) => section.modules);
    // 已开考的学生即使后来被移出名单，也保留入场与继续作答的资格
    const hasAccess = inRoster || attempt !== null;
    const blockReason = joinBlockReason({
      archived: exam.archivedAt !== null,
      examReady: exam.status === 'READY',
      inRoster: hasAccess,
      attemptStatus: attempt?.status ?? null,
    });

    return {
      examId: exam.id,
      examTitle: exam.title,
      code: exam.code ?? '',
      moduleCount: modules.length,
      questionCount: modules.reduce((total, module) => total + module.questions.length, 0),
      totalSec: modules.reduce((total, module) => total + module.durationSec, 0),
      iAmInRoster: hasAccess,
      attemptId: attempt?.id ?? null,
      attemptStatus: attempt?.status ?? null,
      canJoinNow: blockReason === null,
      joinBlockedReason: blockReason,
    };
  }

  async join(code: string, studentId: string): Promise<JoinResponse> {
    const exam = await this.findByCode(code);

    if (exam.archivedAt !== null) {
      throw new ApiException('EXAM_ARCHIVED', '本套题已归档，请联系老师', 409);
    }
    if (exam.status !== 'READY') {
      throw new ApiException('EXAM_NOT_READY', '套题尚未就绪，暂时不能开始考试', 409);
    }

    const existing = await this.prisma.client.attempt.findUnique({
      where: { examId_studentId: { examId: exam.id, studentId } },
      select: { id: true, status: true },
    });
    if (existing) {
      if (existing.status === 'SUBMITTED') {
        throw new ApiException('ALREADY_SUBMITTED', '你已提交本套答卷', 409);
      }
      if (existing.status === 'VOID') {
        throw new ApiException('ATTEMPT_VOIDED', '本次答卷已作废', 409);
      }
      // 已经开始的答卷不受名单变动影响，随时可以继续
      return { attemptId: existing.id, resumed: true };
    }

    const inRoster = await this.isInRoster(exam.id, studentId);
    if (!inRoster) {
      throw new ApiException('NOT_IN_ROSTER', '你不在本套题的应考名单中', 403);
    }

    const snapshot = await this.buildSnapshot(exam.id);
    const moduleIds = snapshot.sections.flatMap((section) =>
      section.modules.map((module) => module.id)
    );

    try {
      const created = await this.prisma.client.attempt.create({
        data: {
          examId: exam.id,
          studentId,
          snapshot: snapshot as unknown as Prisma.InputJsonValue,
          moduleStates: {
            create: moduleIds.map((moduleId) => ({ moduleId, status: 'PENDING' })),
          },
        },
        select: { id: true },
      });
      return { attemptId: created.id, resumed: false };
    } catch (error) {
      // 两台设备同时开考时唯一约束兜底，冲突方直接复用已创建的答卷
      const duplicated =
        error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
      if (!duplicated) throw error;
      const raced = await this.prisma.client.attempt.findUniqueOrThrow({
        where: { examId_studentId: { examId: exam.id, studentId } },
        select: { id: true },
      });
      return { attemptId: raced.id, resumed: true };
    }
  }

  private async findByCode(code: string): Promise<EntryRow> {
    const normalized = normalizeExamCode(code);
    if (normalized.length === 0) {
      throw new ApiException('VALIDATION_FAILED', '请填写试卷短码', 400);
    }
    const exam = await this.prisma.client.exam.findUnique({
      where: { code: normalized },
      include: ENTRY_INCLUDE,
    });
    if (!exam) {
      throw new ApiException('NOT_FOUND', '短码无效，请向老师确认', 404);
    }
    return exam;
  }

  private async buildSnapshot(examId: string): Promise<AttemptSnapshot> {
    const exam = await this.prisma.client.exam.findUnique({
      where: { id: examId },
      include: {
        sections: {
          include: {
            modules: {
              include: {
                questions: { include: { question: true } },
              },
            },
          },
        },
      },
    });
    if (!exam) {
      throw new ApiException('NOT_FOUND', '套题不存在', 404);
    }

    const sections = [...exam.sections]
      .sort((left, right) => left.orderIndex - right.orderIndex)
      .map((section) => ({
        id: section.id,
        title: section.title,
        orderIndex: section.orderIndex,
        modules: [...section.modules]
          .sort((left, right) => left.orderIndex - right.orderIndex)
          .map((module) => ({
            id: module.id,
            title: module.title,
            orderIndex: module.orderIndex,
            durationSec: module.durationSec,
            allowReview: module.allowReview,
            timed: module.timed,
            questionIds: [...module.questions]
              .sort((left, right) => left.orderIndex - right.orderIndex)
              .map((entry) => entry.questionId),
          })),
      }));

    const questions: Record<string, SnapshotQuestion> = {};
    const entries = exam.sections.flatMap((section) =>
      section.modules.flatMap((module) => module.questions)
    );
    for (const entry of entries) {
      const row = entry.question;
      questions[row.id] = {
        id: row.id,
        type: row.type,
        passageHtml: row.passageHtml,
        stemHtml: row.stemHtml,
        choices: ChoicesSchema.parse(row.choices),
        correct: AnswerKeySchema.parse(row.answerKey).correct,
        explanationHtml: row.explanationHtml,
        skillDomain: row.skillDomain as SkillDomain,
        questionType: row.questionType,
        knowledgePoint: row.knowledgePoint,
      };
    }

    return AttemptSnapshotSchema.parse({
      schemaVersion: 1,
      pauseOnExit: exam.pauseOnExit,
      sections,
      questions,
    });
  }
}
