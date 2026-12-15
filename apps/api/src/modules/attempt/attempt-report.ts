import {
  CHOICE_KEYS,
  type AttemptSnapshot,
  type ChoiceKey,
  type ReportQuestion,
} from '@satmock/contracts';

export type FlatSnapshotQuestion = {
  questionId: string;
  moduleId: string;
  moduleTitle: string;
  orderIndex: number;
  durationSec: number;
  timed: boolean;
};

export type TimingEvent = {
  seq: number;
  type: string;
  questionId: string | null;
  moduleId: string | null;
  clientElapsedMs: number | null;
  payload?: unknown;
};

export type QuestionViewSegment = {
  startMs: number;
  endMs: number | null;
};

export type QuestionChange = {
  atMs: number;
  fromChoice: ChoiceKey | null;
  toChoice: ChoiceKey | null;
  sinceViewMs: number | null;
  // 做出这次选择时本题累计停留的毫秒数，多次进入同一题会把前几次的停留一起算进来
  questionElapsedMs: number;
};

export type StoredAnswer = {
  choiceKey: ChoiceKey | null;
  flagged: boolean;
  changeCount: number;
};

const EMPTY_ANSWER: StoredAnswer = { choiceKey: null, flagged: false, changeCount: 0 };

// 新快照直接带 questionType / knowledgePoint；旧快照只有 skillSub（B-C 或单独的 B），在这里拆开兼容
export function resolveTaxonomy(question: {
  skillSub?: string | null;
  questionType?: string | null;
  knowledgePoint?: string | null;
}): { questionType: string | null; knowledgePoint: string | null } {
  const legacy = question.skillSub?.trim() ?? '';
  let legacyType: string | null = null;
  let legacyPoint: string | null = null;
  if (legacy !== '') {
    const dash = legacy.indexOf('-');
    if (dash > 0) {
      legacyType = legacy.slice(0, dash).trim();
      legacyPoint = legacy.slice(dash + 1).trim() || null;
    } else {
      legacyType = legacy;
    }
  }
  return {
    questionType: question.questionType ?? legacyType,
    knowledgePoint: question.knowledgePoint ?? legacyPoint,
  };
}

export function flattenSnapshotQuestions(snapshot: AttemptSnapshot): FlatSnapshotQuestion[] {
  return snapshot.sections.flatMap((section) =>
    section.modules.flatMap((module) =>
      module.questionIds.map((questionId, index) => ({
        questionId,
        moduleId: module.id,
        moduleTitle: module.title,
        orderIndex: index + 1,
        durationSec: module.durationSec,
        timed: module.timed,
      }))
    )
  );
}

export function computeQuestionViewSegments(
  flat: FlatSnapshotQuestion[],
  events: TimingEvent[]
): Map<string, QuestionViewSegment[]> {
  const segments = new Map<string, QuestionViewSegment[]>();
  const timed = events
    .filter((event) => event.clientElapsedMs !== null)
    .sort((left, right) => left.seq - right.seq);
  const boundaryTypes = new Set(['question_view', 'module_submit', 'attempt_submit']);

  for (let index = 0; index < timed.length; index += 1) {
    const current = timed[index];
    if (current.type !== 'question_view' || current.questionId === null) continue;
    const start = current.clientElapsedMs as number;
    let nextElapsed: number | null = null;
    for (let cursor = index + 1; cursor < timed.length; cursor += 1) {
      const candidate = timed[cursor];
      if (candidate.clientElapsedMs === null || !boundaryTypes.has(candidate.type)) continue;
      if (candidate.clientElapsedMs < start) continue;
      nextElapsed = candidate.clientElapsedMs;
      break;
    }
    const list = segments.get(current.questionId) ?? [];
    list.push({ startMs: start, endMs: nextElapsed });
    segments.set(current.questionId, list);
  }
  return segments;
}

export function computeQuestionTimes(
  flat: FlatSnapshotQuestion[],
  events: TimingEvent[]
): Map<string, number> {
  // 不计时模块没有时长上限，单题用时按实际停留累计
  const limitByQuestion = new Map(
    flat.map(
      (item) => [item.questionId, item.timed ? item.durationSec * 1000 : null] as const
    )
  );
  const segments = computeQuestionViewSegments(flat, events);
  const clamped = new Map<string, number>();

  for (const [questionId, list] of segments) {
    const limit = limitByQuestion.get(questionId);
    if (limit === undefined) continue;
    let total = 0;
    for (const segment of list) {
      if (segment.endMs === null) continue;
      const delta = segment.endMs - segment.startMs;
      if (delta > 0) total += delta;
    }
    if (total > 0) clamped.set(questionId, limit === null ? total : Math.min(total, limit));
  }
  return clamped;
}

function toChoiceKey(value: unknown): ChoiceKey | null {
  return typeof value === 'string' && (CHOICE_KEYS as readonly string[]).includes(value)
    ? (value as ChoiceKey)
    : null;
}

export function buildQuestionChanges(events: TimingEvent[]): Map<string, QuestionChange[]> {
  const changes = new Map<string, QuestionChange[]>();
  const lastViewStart = new Map<string, number>();
  const segmentsByQuestion = computeQuestionViewSegments([], events);
  const ordered = [...events].sort((left, right) => left.seq - right.seq);

  for (const event of ordered) {
    if (event.clientElapsedMs === null || event.questionId === null) continue;
    if (event.type === 'question_view') {
      lastViewStart.set(event.questionId, event.clientElapsedMs);
      continue;
    }
    if (event.type !== 'answer_change') continue;

    const payload = (event.payload ?? {}) as Record<string, unknown>;
    const atMs = event.clientElapsedMs;
    const viewStart = lastViewStart.get(event.questionId);
    const sinceViewMs = viewStart === undefined ? null : Math.max(0, atMs - viewStart);

    // 把此前各次停留按完整时长累加，再加上本次停留到选择时刻的时长
    let questionElapsedMs = 0;
    let matched = false;
    for (const segment of segmentsByQuestion.get(event.questionId) ?? []) {
      if (atMs < segment.startMs) break;
      if (segment.endMs !== null && atMs > segment.endMs) {
        questionElapsedMs += segment.endMs - segment.startMs;
        continue;
      }
      questionElapsedMs += atMs - segment.startMs;
      matched = true;
      break;
    }
    if (!matched) questionElapsedMs = sinceViewMs ?? 0;

    const list = changes.get(event.questionId) ?? [];
    list.push({
      atMs,
      fromChoice: toChoiceKey(payload.from),
      toChoice: toChoiceKey(payload.to),
      sinceViewMs,
      questionElapsedMs: Math.max(0, Math.round(questionElapsedMs)),
    });
    changes.set(event.questionId, list);
  }
  return changes;
}

export function toReportQuestion(
  item: FlatSnapshotQuestion,
  snapshot: AttemptSnapshot,
  stored: Map<string, StoredAnswer>,
  times: Map<string, number>,
  options: { includeCorrect: boolean; includeExplanation: boolean }
): ReportQuestion {
  const question = snapshot.questions[item.questionId];
  if (!question) {
    throw new Error(`答卷快照缺少题目 ${item.questionId}`);
  }
  const answer = stored.get(item.questionId) ?? EMPTY_ANSWER;
  return {
    questionId: item.questionId,
    moduleTitle: item.moduleTitle,
    orderIndex: item.orderIndex,
    passageHtml: question.passageHtml,
    stemHtml: question.stemHtml,
    choices: question.choices,
    myChoiceKey: answer.choiceKey,
    correctChoiceKey: options.includeCorrect ? question.correct : null,
    explanationHtml: options.includeExplanation ? question.explanationHtml : null,
    isCorrect: answer.choiceKey === question.correct,
    timeSpentMs: times.get(item.questionId) ?? null,
    changeCount: answer.changeCount,
    flagged: answer.flagged,
  };
}
