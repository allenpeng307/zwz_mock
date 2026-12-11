import { AttemptSnapshotSchema, type BankChoiceStat, type ChoiceKey } from '@satmock/contracts';
import type { Prisma } from '@satmock/db';
import type { PrismaService } from '../../common/prisma.service';
import { computeQuestionTimes, flattenSnapshotQuestions, type TimingEvent } from './attempt-report';

// 统计一份答卷时需要的时序与作答数据
export type AttemptTiming = {
  attemptId: string;
  times: Map<string, number>;
  scorePercent: number | null;
  choiceByQuestion: Map<string, ChoiceKey>;
};

// 单题在全部已交卷答卷上的作答分布
export type QuestionOutcome = {
  correct: number;
  answered: number;
  times: number[];
  choiceCounts: Map<ChoiceKey, number>;
};

export const ATTEMPT_TIMING_INCLUDE = {
  answers: { select: { questionId: true, choiceKey: true } },
  events: {
    select: {
      seq: true,
      type: true,
      questionId: true,
      moduleId: true,
      payload: true,
      clientElapsedMs: true,
    },
    orderBy: { seq: 'asc' },
  },
} satisfies Prisma.AttemptInclude;

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function toTimingEvent(row: {
  seq: number;
  type: string;
  questionId: string | null;
  moduleId: string | null;
  payload: Prisma.JsonValue | null;
  clientElapsedMs: number | null;
}): TimingEvent {
  return {
    seq: row.seq,
    type: row.type,
    questionId: row.questionId,
    moduleId: row.moduleId,
    payload: row.payload ?? undefined,
    clientElapsedMs: row.clientElapsedMs,
  };
}

type AttemptTimingRow = Prisma.AttemptGetPayload<{ include: typeof ATTEMPT_TIMING_INCLUDE }>;

function buildAttemptTiming(row: AttemptTimingRow): {
  timing: AttemptTiming;
  questionIds: Set<string>;
} {
  const snapshot = AttemptSnapshotSchema.parse(row.snapshot);
  const flat = flattenSnapshotQuestions(snapshot);
  const events = row.events.map(toTimingEvent);
  const choiceByQuestion = new Map<string, ChoiceKey>();
  for (const answer of row.answers) {
    if (answer.choiceKey !== null) {
      choiceByQuestion.set(answer.questionId, answer.choiceKey as ChoiceKey);
    }
  }
  return {
    timing: {
      attemptId: row.id,
      times: computeQuestionTimes(flat, events),
      scorePercent:
        row.rawScore !== null && row.maxScore !== null && row.maxScore > 0
          ? (row.rawScore / row.maxScore) * 100
          : null,
      choiceByQuestion,
    },
    questionIds: new Set(flat.map((question) => question.questionId)),
  };
}

// 统计口径只取已交卷答卷
export async function loadSubmittedAttemptTimings(
  prisma: PrismaService,
  examIds: string[]
): Promise<Map<string, AttemptTiming[]>> {
  const result = new Map<string, AttemptTiming[]>();
  if (examIds.length === 0) return result;

  const rows = await prisma.client.attempt.findMany({
    where: { examId: { in: examIds }, status: 'SUBMITTED' },
    include: ATTEMPT_TIMING_INCLUDE,
  });

  for (const row of rows) {
    const { timing } = buildAttemptTiming(row);
    const list = result.get(row.examId) ?? [];
    list.push(timing);
    result.set(row.examId, list);
  }
  return result;
}

// 真题题目会被多套系统组卷重复使用，按题目归并才能覆盖全部答卷
export async function loadSubmittedAttemptTimingsForQuestions(
  prisma: PrismaService,
  questionIds: string[]
): Promise<Map<string, AttemptTiming[]>> {
  const result = new Map<string, AttemptTiming[]>();
  if (questionIds.length === 0) return result;

  const wanted = new Set(questionIds);
  const rows = await prisma.client.attempt.findMany({
    where: {
      status: 'SUBMITTED',
      answers: { some: { questionId: { in: questionIds } } },
    },
    include: ATTEMPT_TIMING_INCLUDE,
  });

  for (const row of rows) {
    const { timing, questionIds: touched } = buildAttemptTiming(row);
    for (const questionId of touched) {
      if (!wanted.has(questionId)) continue;
      const list = result.get(questionId) ?? [];
      list.push(timing);
      result.set(questionId, list);
    }
  }
  return result;
}

export function questionOutcome(
  attempts: AttemptTiming[],
  questionId: string,
  correctKey: ChoiceKey | null
): QuestionOutcome {
  const outcome: QuestionOutcome = {
    correct: 0,
    answered: 0,
    times: [],
    choiceCounts: new Map(),
  };
  for (const attempt of attempts) {
    const choice = attempt.choiceByQuestion.get(questionId);
    if (choice) {
      outcome.answered += 1;
      outcome.choiceCounts.set(choice, (outcome.choiceCounts.get(choice) ?? 0) + 1);
      if (choice === correctKey) outcome.correct += 1;
    }
    const time = attempt.times.get(questionId);
    if (time !== undefined) outcome.times.push(time);
  }
  return outcome;
}

export function accuracyOf(outcome: QuestionOutcome): number | null {
  return outcome.answered > 0 ? round(outcome.correct / outcome.answered, 4) : null;
}

export function medianTimeMsOf(outcome: QuestionOutcome): number | null {
  const value = median(outcome.times);
  return value === null ? null : Math.round(value);
}

// 区分度：按总分把答卷对半分组，题目在高低两组的正确率之差；答卷不足 4 份时不出数
export function discriminationOf(
  attempts: AttemptTiming[],
  questionId: string,
  correctKey: ChoiceKey | null
): number | null {
  if (correctKey === null) return null;
  const scored = attempts.filter((attempt) => attempt.scorePercent !== null);
  if (scored.length < 4) return null;
  const sorted = [...scored].sort(
    (left, right) => (left.scorePercent as number) - (right.scorePercent as number)
  );
  const half = Math.floor(sorted.length / 2);
  if (half === 0) return null;
  const lower = sorted.slice(0, half);
  const upper = sorted.slice(sorted.length - half);
  const rate = (group: AttemptTiming[]) => {
    let correct = 0;
    for (const attempt of group) {
      if (attempt.choiceByQuestion.get(questionId) === correctKey) correct += 1;
    }
    return correct / group.length;
  };
  return round(rate(upper) - rate(lower));
}

export function toChoiceStats(
  choiceKeys: readonly ChoiceKey[],
  outcome: QuestionOutcome,
  correctKey: ChoiceKey | null
): BankChoiceStat[] {
  return choiceKeys.map((key) => {
    const count = outcome.choiceCounts.get(key) ?? 0;
    return {
      key,
      count,
      percent: outcome.answered > 0 ? round((count / outcome.answered) * 100, 1) : 0,
      isCorrect: key === correctKey,
    };
  });
}
