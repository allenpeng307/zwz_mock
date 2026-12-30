import { Injectable } from '@nestjs/common';
import type { AttemptModuleState } from '@satmock/db';
import { Prisma } from '@satmock/db';
import {
  AttemptQuestionsResponseSchema,
  AttemptReviewSchema,
  AttemptSnapshotSchema,
  CHOICE_KEYS,
  MODULE_STATES,
  type AttemptPauseAck,
  type AttemptReview,
  type AttemptQuestionsResponse,
  type AttemptSnapshot,
  type ChoiceKey,
  type EventsAck,
  type ModuleState,
  type ModuleStateForStudent,
  type MyAttempt,
  type MyAttemptListResponse,
  type ProgressAck,
  type ProgressPayload,
  type QuestionForStudent,
  type ResponseEventBatch,
  type SnapshotModule,
  type SubmitPayload,
  type SubmitResult,
  type SubmittedModuleState,
} from '@satmock/contracts';
import { z } from 'zod';
import { ApiException } from '../../common/api-error';
import { PrismaService } from '../../common/prisma.service';
import { REPORT_FOOTER_TEXT } from '../../common/report-footer';
import { toPlainText } from '../../common/rich-text';
import {
  medianFromBucketCounts,
  questionStatAccuracy,
  toQuestionStatChoiceStats,
  toTimeBucketMs,
} from './attempt-aggregate';
import {
  buildQuestionChanges,
  computeQuestionTimes,
  computeQuestionViewSegments,
  flattenSnapshotQuestions,
  resolveTaxonomy,
  toReportQuestion,
  type FlatSnapshotQuestion,
  type StoredAnswer,
} from './attempt-report';
import { wrongQuestionIdsOf } from './wrong-question-utils';

const ModuleStateSchema = z.enum(MODULE_STATES);
const ChoiceKeySchema = z.enum(CHOICE_KEYS);

@Injectable()
export class AttemptService {
  constructor(private readonly prisma: PrismaService) {}

  async questions(attemptId: string, studentId: string): Promise<AttemptQuestionsResponse> {
    const attempt = await this.loadAttempt(attemptId, studentId);
    if (attempt.status !== 'IN_PROGRESS') {
      throw new ApiException('ALREADY_SUBMITTED', '本套答卷已提交', 409);
    }

    const snapshot = AttemptSnapshotSchema.parse(attempt.snapshot);
    const nowMs = Date.now();
    await this.resumePausedModules(attemptId, snapshot, nowMs);
    await this.settleExpiredModules(attemptId, nowMs);
    const [states, storedAnswers] = await Promise.all([
      this.prisma.client.attemptModuleState.findMany({ where: { attemptId } }),
      this.prisma.client.attemptAnswer.findMany({
        where: { attemptId },
        select: { questionId: true, choiceKey: true, flagged: true, changeCount: true },
      }),
    ]);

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

    return AttemptQuestionsResponseSchema.parse({
      attemptId: attempt.id,
      examTitle: attempt.exam.title,
      examCode: attempt.exam.code,
      status: attempt.status,
      serverNowMs: nowMs,
      startedAtMs: attempt.startedAt.getTime(),
      pauseOnExit: snapshot.pauseOnExit,
      sections: snapshot.sections,
      questions,
      moduleStates: states.map((state) => this.toModuleState(state)),
      answers: storedAnswers.map((answer) => ({
        questionId: answer.questionId,
        choiceKey: ChoiceKeySchema.nullable().parse(answer.choiceKey),
        flagged: answer.flagged,
        changeCount: answer.changeCount,
      })),
    });
  }

  // 学生首页的套卷卡片：只读聚合，不触发任何计时结算，打开卡片时再走正常的取题流程
  async myAttempts(studentId: string): Promise<MyAttemptListResponse> {
    const attempts = await this.prisma.client.attempt.findMany({
      where: { studentId },
      include: {
        exam: {
          select: { id: true, title: true, code: true, reportPublishedAt: true, showResult: true },
        },
        moduleStates: { select: { status: true } },
        answers: { select: { questionId: true, choiceKey: true } },
      },
      orderBy: { startedAt: 'desc' },
    });

    const prepared = attempts.map((attempt) => {
      const snapshot = AttemptSnapshotSchema.parse(attempt.snapshot);
      const modules = snapshot.sections.flatMap((section) => section.modules);
      const reportAvailable =
        attempt.status === 'SUBMITTED' &&
        attempt.exam.reportPublishedAt !== null &&
        attempt.exam.showResult;
      const answerByQuestion = new Map(
        attempt.answers.map((answer) => [answer.questionId, answer.choiceKey])
      );
      const wrongIds =
        attempt.status === 'SUBMITTED'
          ? wrongQuestionIdsOf(snapshot, answerByQuestion)
          : [];
      return { attempt, snapshot, modules, reportAvailable, wrongIds };
    });

    const wrongAttemptIds = prepared
      .filter((entry) => entry.wrongIds.length > 0)
      .map((entry) => entry.attempt.id);
    const attemptIds = attempts.map((attempt) => attempt.id);
    const [notes, practices] = await Promise.all([
      wrongAttemptIds.length > 0
        ? this.prisma.client.wrongQuestionNote.findMany({
            where: { attemptId: { in: wrongAttemptIds } },
            select: { attemptId: true, questionId: true, contentHtml: true },
          })
        : Promise.resolve([]),
      attemptIds.length > 0
        ? this.prisma.client.wrongQuestionPractice.findMany({
            where: { studentId, sourceAttemptId: { in: attemptIds } },
            orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
            select: {
              id: true,
              sourceAttemptId: true,
              status: true,
              questionCount: true,
              correctCount: true,
              startedAt: true,
              submittedAt: true,
            },
          })
        : Promise.resolve([]),
    ]);
    const analyzedKeys = new Set(
      notes
        .filter((note) => toPlainText(note.contentHtml).length > 0)
        .map((note) => `${note.attemptId}:${note.questionId}`)
    );
    const latestPracticeByAttempt = new Map<
      string,
      (typeof practices)[number]
    >();
    for (const practice of practices) {
      if (!latestPracticeByAttempt.has(practice.sourceAttemptId)) {
        latestPracticeByAttempt.set(practice.sourceAttemptId, practice);
      }
    }

    const items: MyAttempt[] = prepared.map(
      ({ attempt, snapshot, modules, reportAvailable, wrongIds }) => {
        const analyzedCount = wrongIds.filter((questionId) =>
          analyzedKeys.has(`${attempt.id}:${questionId}`)
        ).length;
        const canRedoWrongQuestions =
          reportAvailable &&
          wrongIds.length > 0 &&
          analyzedCount === wrongIds.length;
        const redoBlockedReason = !reportAvailable
          ? null
          : wrongIds.length === 0
            ? '本次套卷没有错题'
            : analyzedCount < wrongIds.length
              ? `还有 ${wrongIds.length - analyzedCount} 道错题尚未完成错题分析`
              : null;
        const latestPractice = latestPracticeByAttempt.get(attempt.id);
        const reviewed = attempt.status === 'SUBMITTED' && analyzedCount === wrongIds.length;
        const attemptStatus =
          attempt.status === 'SUBMITTED' ? (reviewed ? 'REVIEWED' : 'SUBMITTED') : attempt.status;

        return {
          attemptId: attempt.id,
          examId: attempt.exam.id,
          examTitle: attempt.exam.title,
          examCode: attempt.exam.code,
          status: attemptStatus,
          startedAt: attempt.startedAt.toISOString(),
          lastProgressAt: attempt.lastProgressAt?.toISOString() ?? null,
          submittedAt: attempt.submittedAt?.toISOString() ?? null,
          moduleTotal: modules.length,
          moduleDone: attempt.moduleStates.filter((state) => state.status === 'SUBMITTED').length,
          answeredCount: attempt.answers.filter((answer) => answer.choiceKey !== null).length,
          questionTotal: Object.keys(snapshot.questions).length,
          // 报告未发布时不下发分数，避免学生从接口里提前看到成绩
          rawScore: reportAvailable ? attempt.rawScore : null,
          maxScore: reportAvailable ? attempt.maxScore : null,
          reportAvailable,
          wrongQuestionCount: wrongIds.length,
          analyzedWrongQuestionCount: analyzedCount,
          canRedoWrongQuestions,
          redoBlockedReason,
          latestPractice: latestPractice
            ? {
                practiceId: latestPractice.id,
                status: latestPractice.status,
                questionCount: latestPractice.questionCount,
                correctCount: latestPractice.correctCount,
                startedAt: latestPractice.startedAt.toISOString(),
                submittedAt: latestPractice.submittedAt?.toISOString() ?? null,
              }
            : null,
        };
      }
    );

    // 进行中的答卷排在最前，其余按交卷时间倒序，学生一进首页就能接着做
    const rank = (status: MyAttempt['status']) => (status === 'IN_PROGRESS' ? 0 : 1);
    items.sort((left, right) => {
      const byStatus = rank(left.status) - rank(right.status);
      if (byStatus !== 0) return byStatus;
      return Date.parse(right.submittedAt ?? right.startedAt) - Date.parse(left.submittedAt ?? left.startedAt);
    });

    return { items };
  }

  async startModule(
    attemptId: string,
    moduleId: string,
    studentId: string
  ): Promise<ModuleStateForStudent> {
    const attempt = await this.loadAttempt(attemptId, studentId);
    if (attempt.status !== 'IN_PROGRESS') {
      throw new ApiException('ALREADY_SUBMITTED', '本套答卷已提交', 409);
    }

    const snapshot = AttemptSnapshotSchema.parse(attempt.snapshot);
    const orderedModules = snapshot.sections.flatMap((section) => section.modules);
    const moduleIndex = orderedModules.findIndex((module) => module.id === moduleId);
    if (moduleIndex === -1) {
      throw new ApiException('NOT_FOUND', '模块不属于本套答卷', 404);
    }

    const nowMs = Date.now();
    await this.resumePausedModules(attemptId, snapshot, nowMs);
    await this.settleExpiredModules(attemptId, nowMs);
    const states = await this.prisma.client.attemptModuleState.findMany({ where: { attemptId } });
    const stateMap = new Map(states.map((state) => [state.moduleId, state]));

    const current = stateMap.get(moduleId);
    if (!current) {
      throw new ApiException('NOT_FOUND', '模块状态不存在', 404);
    }
    if (current.status === 'SUBMITTED' || current.status === 'LOCKED') {
      throw new ApiException('MODULE_CLOSED', '该模块已结束，不能再次进入', 409);
    }

    for (const previous of orderedModules.slice(0, moduleIndex)) {
      if (stateMap.get(previous.id)?.status !== 'SUBMITTED') {
        throw new ApiException('MODULE_ORDER_VIOLATION', '请先完成前一个模块', 409);
      }
    }

    if (current.status === 'ACTIVE') {
      return this.toModuleState(current);
    }

    const currentModule = orderedModules[moduleIndex];
    // 不计时练习模式的模块没有截止时间，由学生自行结束
    const deadlineEpoch = currentModule.timed
      ? BigInt(nowMs + currentModule.durationSec * 1000)
      : null;
    const updated = await this.prisma.client.attemptModuleState.update({
      where: { attemptId_moduleId: { attemptId, moduleId } },
      data: {
        status: 'ACTIVE',
        startedAt: new Date(nowMs),
        deadlineEpoch,
        pausedAt: null,
      },
    });
    return this.toModuleState(updated);
  }

  async saveProgress(
    attemptId: string,
    studentId: string,
    payload: ProgressPayload
  ): Promise<ProgressAck> {
    const attempt = await this.loadAttempt(attemptId, studentId);
    if (attempt.status !== 'IN_PROGRESS') {
      throw new ApiException('ALREADY_SUBMITTED', '本套答卷已提交', 409);
    }

    const snapshot = AttemptSnapshotSchema.parse(attempt.snapshot);
    this.assertQuestionsInSnapshot(snapshot, payload.answers.map((answer) => answer.questionId));
    this.assertReportedModules(snapshot, payload.moduleStates ?? []);

    const nowMs = Date.now();
    await this.resumePausedModules(attemptId, snapshot, nowMs);
    // 离线期间开始的模块只能由客户端上报，先激活再修正，否则当前模块会被当作未开始
    await this.applyReportedModuleStates(attemptId, snapshot, payload.moduleStates ?? [], nowMs);
    await this.persistAnswers(attemptId, payload.answers);
    await this.alignTiming(attemptId, payload, nowMs, snapshot);
    await this.prisma.client.attempt.update({
      where: { id: attemptId },
      data: { lastProgressAt: new Date(nowMs) },
    });

    // 本次上报的模块以客户端的剩余时间为准，不参与服务端惰性结算
    await this.settleExpiredModules(attemptId, nowMs, [payload.moduleId]);
    const states = await this.prisma.client.attemptModuleState.findMany({ where: { attemptId } });

    return {
      serverNowMs: nowMs,
      moduleStates: states.map((state) => this.toModuleState(state)),
    };
  }

  async appendEvents(
    attemptId: string,
    studentId: string,
    payload: ResponseEventBatch
  ): Promise<EventsAck> {
    const attempt = await this.loadAttempt(attemptId, studentId);
    if (attempt.status === 'VOID') {
      throw new ApiException('ATTEMPT_VOIDED', '本次答卷已作废', 409);
    }

    const snapshot = AttemptSnapshotSchema.parse(attempt.snapshot);
    const incomingQuestionIds = payload.events
      .map((event) => event.questionId)
      .filter((questionId): questionId is string => typeof questionId === 'string');
    this.assertQuestionsInSnapshot(snapshot, incomingQuestionIds);
    this.assertModulesInSnapshot(snapshot, payload.events);

    const created = await this.prisma.client.responseEvent.createMany({
      data: payload.events.map((event) => ({
        attemptId,
        seq: event.seq,
        type: event.type,
        moduleId: event.moduleId ?? null,
        questionId: event.questionId ?? null,
        payload: (event.payload ?? undefined) as Prisma.InputJsonValue | undefined,
        clientElapsedMs: event.clientElapsedMs ?? null,
      })),
      skipDuplicates: true,
    });

    return { accepted: created.count };
  }

  async pause(attemptId: string, studentId: string): Promise<AttemptPauseAck> {
    const attempt = await this.loadAttempt(attemptId, studentId);
    if (attempt.status !== 'IN_PROGRESS') {
      return { paused: false };
    }
    const snapshot = AttemptSnapshotSchema.parse(attempt.snapshot);
    if (!snapshot.pauseOnExit) {
      return { paused: false };
    }

    const nowMs = Date.now();
    const states = await this.prisma.client.attemptModuleState.findMany({
      where: { attemptId, status: 'ACTIVE' },
    });
    const pausable = states.filter(
      (state) =>
        state.pausedAt === null &&
        state.deadlineEpoch !== null &&
        Number(state.deadlineEpoch) > nowMs
    );
    if (pausable.length === 0) {
      return { paused: states.some((state) => state.pausedAt !== null) };
    }

    await this.prisma.client.attemptModuleState.updateMany({
      where: { attemptId, moduleId: { in: pausable.map((state) => state.moduleId) } },
      data: { pausedAt: new Date(nowMs) },
    });
    return { paused: true };
  }

  async submit(attemptId: string, studentId: string, payload: SubmitPayload): Promise<SubmitResult> {
    if (payload.attemptId !== attemptId) {
      throw new ApiException('VALIDATION_FAILED', '答卷标识不一致', 400);
    }

    const attempt = await this.loadAttempt(attemptId, studentId);
    if (attempt.status === 'SUBMITTED') {
      return {
        attemptId: attempt.id,
        status: 'SUBMITTED',
        rawScore: attempt.rawScore ?? 0,
        maxScore: attempt.maxScore ?? 0,
        submittedAt: attempt.submittedAt?.toISOString() ?? null,
      };
    }
    if (attempt.status === 'VOID') {
      throw new ApiException('ATTEMPT_VOIDED', '本次答卷已作废', 409);
    }

    const snapshot = AttemptSnapshotSchema.parse(attempt.snapshot);
    this.assertQuestionsInSnapshot(snapshot, payload.answers.map((answer) => answer.questionId));
    this.assertReportedModules(snapshot, payload.moduleStates);

    // 离线期间完成的模块时间线由客户端上报，服务端采纳后判分
    await this.applyReportedModuleStates(attemptId, snapshot, payload.moduleStates, Date.now());
    await this.persistAnswers(attemptId, payload.answers);

    const storedAnswers = await this.prisma.client.attemptAnswer.findMany({
      where: { attemptId },
      select: { questionId: true, choiceKey: true },
    });
    const answerByQuestion = new Map(
      storedAnswers.map((answer) => [answer.questionId, answer.choiceKey])
    );

    const flatQuestions = flattenSnapshotQuestions(snapshot);
    const timingEvents = await this.prisma.client.responseEvent.findMany({
      where: { attemptId },
      orderBy: { seq: 'asc' },
      select: { seq: true, type: true, questionId: true, moduleId: true, clientElapsedMs: true },
    });
    const times = computeQuestionTimes(flatQuestions, timingEvents);
    const { statWrites, bucketWrites } = await this.buildQuestionStatWrites(
      snapshot,
      flatQuestions,
      times,
      answerByQuestion
    );

    let rawScore = 0;
    let maxScore = 0;
    const perSection = snapshot.sections.map((section) => {
      let sectionRaw = 0;
      let sectionMax = 0;
      for (const module of section.modules) {
        for (const questionId of module.questionIds) {
          sectionMax += 1;
          const expected = snapshot.questions[questionId]?.correct;
          if (expected !== undefined && answerByQuestion.get(questionId) === expected) {
            sectionRaw += 1;
          }
        }
      }
      rawScore += sectionRaw;
      maxScore += sectionMax;
      return {
        sectionId: section.id,
        sectionTitle: section.title,
        rawScore: sectionRaw,
        maxScore: sectionMax,
      };
    });

    const submittedAt = new Date();
    await this.prisma.client.$transaction([
      this.prisma.client.attemptModuleState.updateMany({
        where: { attemptId, status: { in: ['PENDING', 'ACTIVE'] } },
        data: { status: 'SUBMITTED', submittedAt },
      }),
      this.prisma.client.attempt.update({
        where: { id: attemptId },
        data: {
          status: 'SUBMITTED',
          submittedAt,
          rawScore,
          maxScore,
          perSection: perSection as unknown as Prisma.InputJsonValue,
        },
      }),
      ...statWrites,
      ...bucketWrites,
    ]);

    return {
      attemptId,
      status: 'SUBMITTED',
      rawScore,
      maxScore,
      submittedAt: submittedAt.toISOString(),
    };
  }

  // 答卷复盘：老师始终拿到正确答案与解析，学生端按报告开关裁剪
  async review(attemptId: string): Promise<AttemptReview> {
    const view = await this.loadGradingView(attemptId);
    return this.toReview(view, { includeCorrect: true, includeExplanation: true, hidden: false });
  }

  async studentReview(attemptId: string, studentId: string): Promise<AttemptReview> {
    const view = await this.loadGradingView(attemptId);
    if (view.attempt.studentId !== studentId) {
      throw new ApiException('ROLE_FORBIDDEN', '不能访问其他学生的答卷', 403);
    }
    if (view.attempt.status === 'VOID') {
      throw new ApiException('ATTEMPT_VOIDED', '本次答卷已作废', 409);
    }
    if (view.attempt.status !== 'SUBMITTED') {
      throw new ApiException('VALIDATION_FAILED', '答卷尚未提交', 409);
    }
    const exam = view.attempt.exam;
    const visible = exam.reportPublishedAt !== null && exam.showResult;
    return this.toReview(view, {
      includeCorrect: visible && exam.showCorrectAnswer,
      includeExplanation: visible && exam.showExplanation,
      hidden: !visible,
    });
  }

  private async toReview(
    view: Awaited<ReturnType<AttemptService['loadGradingView']>>,
    options: { includeCorrect: boolean; includeExplanation: boolean; hidden: boolean }
  ): Promise<AttemptReview> {
    const views = computeQuestionViewSegments(view.flat, view.timingEvents);
    const changes = buildQuestionChanges(view.timingEvents);
    const questionIds = [...new Set(view.flat.map((item) => item.questionId))];
    const [metaRows, statRows, noteRows] = await Promise.all([
      this.prisma.client.question.findMany({
        where: { id: { in: questionIds } },
        select: { id: true, difficulty: true, sourceNote: true },
      }),
      this.prisma.client.questionStat.findMany({
        where: { questionId: { in: questionIds } },
      }),
      this.prisma.client.wrongQuestionNote.findMany({
        where: { attemptId: view.attempt.id, questionId: { in: questionIds } },
        select: { questionId: true, contentHtml: true },
      }),
    ]);
    const metaById = new Map(metaRows.map((row) => [row.id, row]));
    const statById = new Map(statRows.map((row) => [row.questionId, row]));
    const analysisById = new Map(
      noteRows.map((row) => [
        row.questionId,
        toPlainText(row.contentHtml).length > 0 ? row.contentHtml : null,
      ])
    );

    return AttemptReviewSchema.parse({
      attemptId: view.attempt.id,
      examId: view.attempt.examId,
      examTitle: view.attempt.exam.title,
      examCode: view.attempt.exam.code,
      studentId: view.attempt.studentId,
      username: view.attempt.student.username,
      displayName: view.attempt.student.displayName,
      status: view.attempt.status,
      startedAt: view.attempt.startedAt.toISOString(),
      submittedAt: view.attempt.submittedAt?.toISOString() ?? null,
      rawScore: options.hidden ? null : view.attempt.rawScore,
      maxScore: options.hidden ? null : view.attempt.maxScore,
      totalUsedMs:
        options.hidden || view.attempt.submittedAt === null
          ? null
          : view.attempt.submittedAt.getTime() - view.attempt.startedAt.getTime(),
      published: view.attempt.exam.reportPublishedAt !== null,
      showResult: view.attempt.exam.showResult,
      showCorrectAnswer: view.attempt.exam.showCorrectAnswer,
      showExplanation: view.attempt.exam.showExplanation,
      footerText: REPORT_FOOTER_TEXT,
      modules: options.hidden
        ? []
        : view.snapshot.sections.flatMap((section) =>
            section.modules.map((module) => ({
              moduleId: module.id,
              title: module.title,
              sectionTitle: section.title,
              durationSec: module.durationSec,
              timed: module.timed,
              questionIds: [...module.questionIds],
            }))
          ),
      questions: options.hidden
        ? []
        : view.flat.map((item) => {
            const question = view.snapshot.questions[item.questionId];
            if (!question) {
              throw new Error(`答卷快照缺少题目 ${item.questionId}`);
            }
            const meta = metaById.get(item.questionId);
            const stat = statById.get(item.questionId);
            return {
              ...toReportQuestion(item, view.snapshot, view.stored, view.times, {
                includeCorrect: options.includeCorrect,
                includeExplanation: options.includeExplanation,
              }),
              views: views.get(item.questionId) ?? [],
              changes: changes.get(item.questionId) ?? [],
              ...(() => {
                const taxonomy = resolveTaxonomy(question);
                return {
                  skillDomain: question.skillDomain,
                  questionType: taxonomy.questionType,
                  knowledgePoint: taxonomy.knowledgePoint,
                };
              })(),
              sourceNote: meta?.sourceNote ?? null,
              difficulty: meta?.difficulty ?? null,
              stats: {
                accuracy: questionStatAccuracy(stat),
                medianTimeMs: stat?.medianTimeMs ?? null,
              },
              choiceStats: toQuestionStatChoiceStats(
                question.choices.map((choice) => choice.key),
                stat,
                options.includeCorrect ? question.correct : null
              ),
              analysisHtml: analysisById.get(item.questionId) ?? null,
            };
          }),
    });
  }

  private async loadGradingView(attemptId: string) {
    const attempt = await this.prisma.client.attempt.findUnique({
      where: { id: attemptId },
      include: {
        exam: {
          select: {
            title: true,
            code: true,
            showResult: true,
            showCorrectAnswer: true,
            showExplanation: true,
            reportPublishedAt: true,
          },
        },
        student: { select: { username: true, displayName: true } },
      },
    });
    if (!attempt) {
      throw new ApiException('NOT_FOUND', '答卷不存在', 404);
    }

    const snapshot = AttemptSnapshotSchema.parse(attempt.snapshot);
    const [answerRows, eventRows] = await Promise.all([
      this.prisma.client.attemptAnswer.findMany({ where: { attemptId } }),
      this.prisma.client.responseEvent.findMany({
        where: { attemptId },
        orderBy: { seq: 'asc' },
        select: {
          seq: true,
          type: true,
          questionId: true,
          moduleId: true,
          clientElapsedMs: true,
          payload: true,
        },
      }),
    ]);

    const flat = flattenSnapshotQuestions(snapshot);
    const stored = new Map<string, StoredAnswer>();
    for (const row of answerRows) {
      stored.set(row.questionId, {
        choiceKey: ChoiceKeySchema.nullable().parse(row.choiceKey),
        flagged: row.flagged,
        changeCount: row.changeCount,
      });
    }
    const answerByQuestion = new Map<string, ChoiceKey | null>();
    for (const [questionId, answer] of stored) {
      answerByQuestion.set(questionId, answer.choiceKey);
    }

    return {
      attempt,
      snapshot,
      flat,
      stored,
      answerByQuestion,
      timingEvents: eventRows,
      times: computeQuestionTimes(flat, eventRows),
    };
  }

  private async buildQuestionStatWrites(
    snapshot: AttemptSnapshot,
    flat: FlatSnapshotQuestion[],
    times: Map<string, number>,
    answerByQuestion: Map<string, string | null>
  ) {
    const questionIds = [...new Set(flat.map((item) => item.questionId))];
    const timedQuestionIds = questionIds.filter((questionId) => times.has(questionId));
    const [existing, existingBuckets] = await Promise.all([
      this.prisma.client.questionStat.findMany({
        where: { questionId: { in: questionIds } },
      }),
      this.prisma.client.questionTimeBucket.findMany({
        where: { questionId: { in: timedQuestionIds } },
        select: { questionId: true, bucketMs: true, count: true },
      }),
    ]);
    const existingById = new Map(existing.map((row) => [row.questionId, row]));
    const bucketsByQuestion = new Map<string, Map<number, number>>();
    for (const row of existingBuckets) {
      const buckets = bucketsByQuestion.get(row.questionId) ?? new Map<number, number>();
      buckets.set(row.bucketMs, row.count);
      bucketsByQuestion.set(row.questionId, buckets);
    }

    const computedAt = new Date();
    const statWrites: Prisma.PrismaPromise<unknown>[] = [];
    const bucketWrites: Prisma.PrismaPromise<unknown>[] = [];

    for (const questionId of questionIds) {
      const previous = existingById.get(questionId);
      const choiceKey = answerByQuestion.get(questionId) ?? null;
      const timeMs = times.get(questionId) ?? null;
      let medianTimeMs = previous?.medianTimeMs ?? null;
      let timeSampleCount = previous?.timeSampleCount ?? 0;
      if (timeMs !== null) {
        const bucketMs = toTimeBucketMs(timeMs);
        const buckets = bucketsByQuestion.get(questionId) ?? new Map<number, number>();
        buckets.set(bucketMs, (buckets.get(bucketMs) ?? 0) + 1);
        medianTimeMs = medianFromBucketCounts(buckets);
        timeSampleCount += 1;
        bucketWrites.push(
          this.prisma.client.questionTimeBucket.upsert({
            where: { questionId_bucketMs: { questionId, bucketMs } },
            create: { questionId, bucketMs, count: 1 },
            update: { count: { increment: 1 } },
          })
        );
      }

      const values = {
        exposureCount: (previous?.exposureCount ?? 0) + 1,
        correctCount:
          (previous?.correctCount ?? 0) +
          (choiceKey === snapshot.questions[questionId]?.correct ? 1 : 0),
        choiceACount: (previous?.choiceACount ?? 0) + (choiceKey === 'A' ? 1 : 0),
        choiceBCount: (previous?.choiceBCount ?? 0) + (choiceKey === 'B' ? 1 : 0),
        choiceCCount: (previous?.choiceCCount ?? 0) + (choiceKey === 'C' ? 1 : 0),
        choiceDCount: (previous?.choiceDCount ?? 0) + (choiceKey === 'D' ? 1 : 0),
        timeSampleCount,
        medianTimeMs,
        computedAt,
      };
      statWrites.push(
        this.prisma.client.questionStat.upsert({
          where: { questionId },
          create: { questionId, ...values },
          update: values,
        })
      );
    }

    return { statWrites, bucketWrites };
  }

  private async loadAttempt(attemptId: string, studentId: string) {
    const attempt = await this.prisma.client.attempt.findUnique({
      where: { id: attemptId },
      include: { exam: { select: { title: true, code: true } } },
    });
    if (!attempt) {
      throw new ApiException('NOT_FOUND', '答卷不存在', 404);
    }
    if (attempt.studentId !== studentId) {
      throw new ApiException('ROLE_FORBIDDEN', '不能访问其他学生的答卷', 403);
    }
    return attempt;
  }

  private assertQuestionsInSnapshot(snapshot: AttemptSnapshot, questionIds: string[]): void {
    for (const questionId of questionIds) {
      if (!snapshot.questions[questionId]) {
        throw new ApiException('VALIDATION_FAILED', '题目不属于本套答卷', 400);
      }
    }
  }

  private assertModulesInSnapshot(snapshot: AttemptSnapshot, events: ResponseEventBatch['events']): void {
    const moduleIds = new Set(
      snapshot.sections.flatMap((section) => section.modules.map((module) => module.id))
    );
    for (const event of events) {
      if (event.moduleId && !moduleIds.has(event.moduleId)) {
        throw new ApiException('VALIDATION_FAILED', '模块不属于本套答卷', 400);
      }
    }
  }

  private assertReportedModules(
    snapshot: AttemptSnapshot,
    reported: SubmittedModuleState[]
  ): void {
    const moduleIds = new Set(
      snapshot.sections.flatMap((section) => section.modules.map((module) => module.id))
    );
    for (const item of reported) {
      if (!moduleIds.has(item.moduleId)) {
        throw new ApiException('VALIDATION_FAILED', '模块不属于本套答卷', 400);
      }
    }
  }

  /**
   * 采纳客户端上报的模块状态。离线期间模块的开始与结束只存在于客户端，
   * 服务端按快照顺序逐条应用，避免把后一个模块提前激活。
   */
  private async applyReportedModuleStates(
    attemptId: string,
    snapshot: AttemptSnapshot,
    reported: SubmittedModuleState[],
    nowMs: number
  ): Promise<void> {
    if (reported.length === 0) return;

    const orderedIds = snapshot.sections.flatMap((section) =>
      section.modules.map((module) => module.id)
    );
    const moduleById = new Map<string, SnapshotModule>();
    for (const section of snapshot.sections) {
      for (const module of section.modules) moduleById.set(module.id, module);
    }

    const reportedById = new Map(reported.map((item) => [item.moduleId, item]));
    const existing = await this.prisma.client.attemptModuleState.findMany({ where: { attemptId } });
    const existingById = new Map(existing.map((state) => [state.moduleId, state]));
    const statusById = new Map(existing.map((state) => [state.moduleId, state.status]));

    for (const moduleId of orderedIds) {
      const item = reportedById.get(moduleId);
      if (!item) continue;
      const current = existingById.get(moduleId);
      if (!current) continue;
      // 服务端已经结束的模块不接受回退
      if (current.status === 'SUBMITTED' || current.status === 'LOCKED') continue;
      if (item.status === 'PENDING') continue;

      if (item.status === 'ACTIVE') {
        const index = orderedIds.indexOf(moduleId);
        const blocked = orderedIds
          .slice(0, index)
          .some((previous) => statusById.get(previous) !== 'SUBMITTED');
        if (blocked) {
          throw new ApiException('MODULE_ORDER_VIOLATION', '请先完成前一个模块', 409);
        }
        const startedAtMs = this.saneTimestamp(item.startedAtMs, nowMs) ?? nowMs;
        const module = moduleById.get(moduleId);
        const deadline = module?.timed
          ? BigInt(startedAtMs + module.durationSec * 1000 + current.pausedTotalMs)
          : null;
        await this.prisma.client.attemptModuleState.update({
          where: { attemptId_moduleId: { attemptId, moduleId } },
          data: {
            status: 'ACTIVE',
            startedAt: current.startedAt ?? new Date(startedAtMs),
            deadlineEpoch: deadline,
            pausedAt: null,
          },
        });
        statusById.set(moduleId, 'ACTIVE');
        continue;
      }

      const submittedAtMs = this.saneTimestamp(item.submittedAtMs, nowMs) ?? nowMs;
      await this.prisma.client.attemptModuleState.update({
        where: { attemptId_moduleId: { attemptId, moduleId } },
        data: {
          status: 'SUBMITTED',
          startedAt: current.startedAt ?? new Date(this.saneTimestamp(item.startedAtMs, nowMs) ?? nowMs),
          submittedAt: new Date(Math.max(submittedAtMs, current.startedAt?.getTime() ?? 0)),
          pausedAt: null,
        },
      });
      statusById.set(moduleId, 'SUBMITTED');
    }
  }

  /** 客户端是计时真源：当前模块的截止时间按上报的剩余时间修正，暂停时长只增不减。 */
  private async alignTiming(
    attemptId: string,
    payload: ProgressPayload,
    nowMs: number,
    snapshot: AttemptSnapshot
  ): Promise<void> {
    const state = await this.prisma.client.attemptModuleState.findUnique({
      where: { attemptId_moduleId: { attemptId, moduleId: payload.moduleId } },
    });
    if (!state) {
      throw new ApiException('VALIDATION_FAILED', '模块不属于本套答卷', 400);
    }
    if (state.status !== 'ACTIVE' || state.pausedAt !== null) return;

    // 不计时模块没有截止时间，客户端上报的剩余时间不参与计算
    const module = snapshot.sections
      .flatMap((section) => section.modules)
      .find((item) => item.id === payload.moduleId);
    if (module && !module.timed) return;

    const data: { deadlineEpoch?: bigint; pausedTotalMs?: number } = {};
    if (payload.remainingMs !== undefined && payload.remainingMs !== null) {
      data.deadlineEpoch = BigInt(nowMs + payload.remainingMs);
    }
    if (payload.pausedMs !== undefined && payload.pausedMs !== null) {
      const pausedTotalMs = Math.max(state.pausedTotalMs, payload.pausedMs);
      if (pausedTotalMs !== state.pausedTotalMs) data.pausedTotalMs = pausedTotalMs;
    }
    if (Object.keys(data).length === 0) return;

    await this.prisma.client.attemptModuleState.update({
      where: { attemptId_moduleId: { attemptId, moduleId: payload.moduleId } },
      data,
    });
  }

  /** 客户端上报的时间戳只用于还原离线时间线，未来时间与过旧时间都不采信。 */
  private saneTimestamp(value: number | null | undefined, nowMs: number): number | null {
    if (value === null || value === undefined) return null;
    if (!Number.isFinite(value)) return null;
    if (value > nowMs + 60_000) return null;
    return value;
  }

  private async persistAnswers(
    attemptId: string,
    answers: SubmitPayload['answers']
  ): Promise<void> {
    if (answers.length === 0) return;

    const existing = await this.prisma.client.attemptAnswer.findMany({
      where: { attemptId, questionId: { in: answers.map((answer) => answer.questionId) } },
      select: { questionId: true, changeCount: true },
    });
    const existingChangeCount = new Map(
      existing.map((answer) => [answer.questionId, answer.changeCount])
    );

    for (const answer of answers) {
      const storedCount = existingChangeCount.get(answer.questionId) ?? 0;
      await this.prisma.client.attemptAnswer.upsert({
        where: { attemptId_questionId: { attemptId, questionId: answer.questionId } },
        create: {
          attemptId,
          questionId: answer.questionId,
          choiceKey: answer.choiceKey,
          flagged: answer.flagged,
          changeCount: answer.changeCount,
        },
        update: {
          choiceKey: answer.choiceKey,
          flagged: answer.flagged,
          changeCount: Math.max(storedCount, answer.changeCount),
        },
      });
    }
  }

  private async resumePausedModules(
    attemptId: string,
    snapshot: AttemptSnapshot,
    nowMs: number
  ): Promise<void> {
    if (!snapshot.pauseOnExit) return;
    const paused = await this.prisma.client.attemptModuleState.findMany({
      where: { attemptId, status: 'ACTIVE', pausedAt: { not: null } },
    });
    for (const state of paused) {
      const pausedMs = state.pausedAt === null ? 0 : Math.max(0, nowMs - state.pausedAt.getTime());
      await this.prisma.client.attemptModuleState.update({
        where: { attemptId_moduleId: { attemptId, moduleId: state.moduleId } },
        data: {
          deadlineEpoch:
            state.deadlineEpoch === null ? null : state.deadlineEpoch + BigInt(pausedMs),
          pausedTotalMs: state.pausedTotalMs + pausedMs,
          pausedAt: null,
        },
      });
    }
  }

  private async settleExpiredModules(
    attemptId: string,
    nowMs: number,
    exclude: string[] = []
  ): Promise<void> {
    const states = await this.prisma.client.attemptModuleState.findMany({ where: { attemptId } });
    const expired = states.filter(
      (state) =>
        state.status === 'ACTIVE' &&
        state.pausedAt === null &&
        !exclude.includes(state.moduleId) &&
        state.deadlineEpoch !== null &&
        Number(state.deadlineEpoch) <= nowMs
    );
    if (expired.length === 0) return;

    await this.prisma.client.attemptModuleState.updateMany({
      where: { attemptId, moduleId: { in: expired.map((state) => state.moduleId) } },
      data: { status: 'SUBMITTED', submittedAt: new Date(nowMs) },
    });
  }

  private toModuleState(state: AttemptModuleState): ModuleStateForStudent {
    return {
      moduleId: state.moduleId,
      status: ModuleStateSchema.parse(state.status) as ModuleState,
      startedAtMs: state.startedAt?.getTime() ?? null,
      deadlineEpochMs: state.deadlineEpoch === null ? null : Number(state.deadlineEpoch),
      submittedAtMs: state.submittedAt?.getTime() ?? null,
    };
  }
}
