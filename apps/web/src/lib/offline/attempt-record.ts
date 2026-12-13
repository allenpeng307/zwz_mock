import type {
  AttemptQuestionsResponse,
  ChoiceKey,
  ModuleState,
  ProgressPayload,
  QuestionForStudent,
  ResponseEventInput,
  SnapshotModule,
  SnapshotSection,
  SubmitPayload,
  SubmittedModuleState,
} from '@satmock/contracts';

export const LOCAL_SCHEMA_VERSION = 1;

export type LocalModuleState = {
  moduleId: string;
  status: Exclude<ModuleState, 'LOCKED'>;
  startedAtMs: number | null;
  deadlineEpochMs: number | null;
  submittedAtMs: number | null;
  pausedTotalMs: number;
};

export type LocalAnswer = {
  choiceKey: ChoiceKey | null;
  flagged: boolean;
  changeCount: number;
};

export type AttemptRecord = {
  attemptId: string;
  schemaVersion: number;
  examTitle: string;
  // 旧本地记录没有这个字段，读取时按 null 处理
  examCode?: string | null;
  pauseOnExit: boolean;
  startedAtMs: number;
  sections: SnapshotSection[];
  questions: Record<string, QuestionForStudent>;
  answers: Record<string, LocalAnswer>;
  moduleStates: LocalModuleState[];
  currentModuleId: string | null;
  questionIndex: number;
  clockOffsetMs: number;
  lastSeq: number;
  pendingEvents: ResponseEventInput[];
  pausedAtMs: number | null;
  // 暂停那一刻冻结的剩余时间，避免暂停期间倒计时继续走；旧记录没有这个字段
  pausedRemainingMs?: number | null;
  submittedAtMs: number | null;
  uploadedAtMs: number | null;
  updatedAtMs: number;
};

function orderedModules(sections: SnapshotSection[]): SnapshotModule[] {
  return sections.flatMap((section) => section.modules);
}

export function modulesOf(record: AttemptRecord): SnapshotModule[] {
  return orderedModules(record.sections);
}

export function findModule(record: AttemptRecord, moduleId: string): SnapshotModule | null {
  return modulesOf(record).find((module) => module.id === moduleId) ?? null;
}

export function stateOf(record: AttemptRecord, moduleId: string): LocalModuleState | null {
  return record.moduleStates.find((state) => state.moduleId === moduleId) ?? null;
}

export function activeModuleState(record: AttemptRecord): LocalModuleState | null {
  return record.moduleStates.find((state) => state.status === 'ACTIVE') ?? null;
}

export function currentModule(record: AttemptRecord): SnapshotModule | null {
  return record.currentModuleId ? findModule(record, record.currentModuleId) : null;
}

export function nextPendingModule(record: AttemptRecord): SnapshotModule | null {
  return (
    modulesOf(record).find((module) => stateOf(record, module.id)?.status !== 'SUBMITTED') ?? null
  );
}

/** 剩余时间由客户端计算：截止时间已经包含累计暂停时长（见 12 章 4.1）。 */
export function remainingMsOf(state: LocalModuleState | null, nowMs: number): number {
  if (!state || state.deadlineEpochMs === null) return 0;
  return Math.max(0, state.deadlineEpochMs - nowMs);
}

/**
 * 暂停期间倒计时冻结在暂停那一刻；恢复后按已经延长的截止时间重新计算。
 * 冻结值缺失（旧记录）时退回按截止时间计算，行为与修复前一致。
 */
export function displayRemainingMsOf(
  record: AttemptRecord,
  state: LocalModuleState | null,
  nowMs: number
): number {
  if (record.pausedAtMs !== null && typeof record.pausedRemainingMs === 'number') {
    return record.pausedRemainingMs;
  }
  return remainingMsOf(state, nowMs);
}

export function nowOnServerClock(record: AttemptRecord, nowMs: number): number {
  return nowMs + record.clockOffsetMs;
}

function toLocalModuleState(state: AttemptQuestionsResponse['moduleStates'][number]): LocalModuleState {
  const status = state.status === 'LOCKED' ? 'SUBMITTED' : state.status;
  return {
    moduleId: state.moduleId,
    status,
    startedAtMs: state.startedAtMs,
    deadlineEpochMs: state.deadlineEpochMs,
    submittedAtMs: state.submittedAtMs,
    pausedTotalMs: 0,
  };
}

export function createRecord(
  response: AttemptQuestionsResponse,
  nowMs: number
): AttemptRecord {
  const answers: Record<string, LocalAnswer> = {};
  for (const answer of response.answers) {
    answers[answer.questionId] = {
      choiceKey: answer.choiceKey,
      flagged: answer.flagged,
      changeCount: answer.changeCount,
    };
  }

  return {
    attemptId: response.attemptId,
    schemaVersion: LOCAL_SCHEMA_VERSION,
    examTitle: response.examTitle,
    examCode: response.examCode,
    pauseOnExit: response.pauseOnExit,
    startedAtMs: response.startedAtMs,
    sections: response.sections,
    questions: response.questions,
    answers,
    moduleStates: response.moduleStates.map(toLocalModuleState),
    currentModuleId: null,
    questionIndex: 0,
    clockOffsetMs: response.serverNowMs - nowMs,
    lastSeq: 0,
    pendingEvents: [],
    pausedAtMs: null,
    pausedRemainingMs: null,
    submittedAtMs: null,
    uploadedAtMs: null,
    updatedAtMs: nowMs,
  };
}

/**
 * 把服务端返回的状态并入本地记录。
 * 本地答案与本地计时是新数据的来源；服务端已结束的模块与新增答案仍然要采纳。
 */
export function mergeServerResponse(
  record: AttemptRecord,
  response: AttemptQuestionsResponse,
  nowMs: number
): AttemptRecord {
  const answers: Record<string, LocalAnswer> = { ...record.answers };
  for (const answer of response.answers) {
    if (!answers[answer.questionId]) {
      answers[answer.questionId] = {
        choiceKey: answer.choiceKey,
        flagged: answer.flagged,
        changeCount: answer.changeCount,
      };
    }
  }

  const serverStates = new Map(response.moduleStates.map((state) => [state.moduleId, state]));
  const moduleStates = record.moduleStates.map((local) => {
    const server = serverStates.get(local.moduleId);
    if (!server) return local;
    if (server.status === 'SUBMITTED' || server.status === 'LOCKED') {
      return {
        ...local,
        status: 'SUBMITTED' as const,
        submittedAtMs: server.submittedAtMs ?? local.submittedAtMs,
      };
    }
    if (local.status === 'SUBMITTED') return local;
    return {
      ...local,
      startedAtMs: local.startedAtMs ?? server.startedAtMs,
      deadlineEpochMs: local.deadlineEpochMs ?? server.deadlineEpochMs,
    };
  });

  return {
    ...record,
    examTitle: response.examTitle,
    examCode: response.examCode,
    pauseOnExit: response.pauseOnExit,
    startedAtMs: response.startedAtMs,
    sections: response.sections,
    questions: response.questions,
    answers,
    moduleStates,
    clockOffsetMs: response.serverNowMs - nowMs,
    updatedAtMs: nowMs,
  };
}

export function setAnswer(
  record: AttemptRecord,
  questionId: string,
  choiceKey: ChoiceKey,
  nowMs: number
): AttemptRecord {
  const previous = record.answers[questionId];
  if (previous?.choiceKey === choiceKey) return record;
  return {
    ...record,
    answers: {
      ...record.answers,
      [questionId]: {
        choiceKey,
        flagged: previous?.flagged ?? false,
        changeCount: (previous?.changeCount ?? 0) + 1,
      },
    },
    updatedAtMs: nowMs,
  };
}

export function clearAnswer(
  record: AttemptRecord,
  questionId: string,
  nowMs: number
): AttemptRecord {
  const previous = record.answers[questionId];
  if (!previous || previous.choiceKey === null) return record;
  return {
    ...record,
    answers: {
      ...record.answers,
      [questionId]: { ...previous, choiceKey: null, changeCount: previous.changeCount + 1 },
    },
    updatedAtMs: nowMs,
  };
}

export function setFlag(
  record: AttemptRecord,
  questionId: string,
  flagged: boolean,
  nowMs: number
): AttemptRecord {
  const previous = record.answers[questionId];
  return {
    ...record,
    answers: {
      ...record.answers,
      [questionId]: {
        choiceKey: previous?.choiceKey ?? null,
        flagged,
        changeCount: previous?.changeCount ?? 0,
      },
    },
    updatedAtMs: nowMs,
  };
}

export function startModuleAt(
  record: AttemptRecord,
  moduleId: string,
  nowMs: number
): AttemptRecord {
  const module = findModule(record, moduleId);
  if (!module) return record;
  return {
    ...record,
    currentModuleId: moduleId,
    questionIndex: 0,
    moduleStates: record.moduleStates.map((state) =>
      state.moduleId === moduleId
        ? {
            moduleId,
            status: 'ACTIVE' as const,
            startedAtMs: nowMs,
            // 不计时练习模式的模块没有截止时间
            deadlineEpochMs: module.timed ? nowMs + module.durationSec * 1000 : null,
            submittedAtMs: null,
            pausedTotalMs: 0,
          }
        : state
    ),
    pausedAtMs: null,
    pausedRemainingMs: null,
    updatedAtMs: nowMs,
  };
}

/** 离开当前模块：本地立即锁定，答案与计时都不再变化。 */
export function finishModuleAt(
  record: AttemptRecord,
  moduleId: string,
  nowMs: number
): AttemptRecord {
  return {
    ...record,
    moduleStates: record.moduleStates.map((state) =>
      state.moduleId === moduleId && state.status !== 'SUBMITTED'
        ? { ...state, status: 'SUBMITTED' as const, submittedAtMs: nowMs }
        : state
    ),
    pausedAtMs: null,
    pausedRemainingMs: null,
    updatedAtMs: nowMs,
  };
}

export function markSubmitted(record: AttemptRecord, nowMs: number): AttemptRecord {
  return {
    ...record,
    submittedAtMs: nowMs,
    pausedAtMs: null,
    pausedRemainingMs: null,
    updatedAtMs: nowMs,
  };
}

/** 页面离开时暂停：只有开启暂停策略且当前模块仍在计时才生效。 */
export function pauseAt(record: AttemptRecord, nowMs: number): AttemptRecord {
  if (!record.pauseOnExit || record.submittedAtMs !== null) return record;
  if (record.pausedAtMs !== null) return record;
  const active = activeModuleState(record);
  if (!active || active.deadlineEpochMs === null) return record;
  return {
    ...record,
    pausedAtMs: nowMs,
    pausedRemainingMs: remainingMsOf(active, nowMs + record.clockOffsetMs),
    updatedAtMs: nowMs,
  };
}

export function resumeAt(record: AttemptRecord, nowMs: number): AttemptRecord {
  if (record.pausedAtMs === null) return record;
  const pausedMs = Math.max(0, nowMs - record.pausedAtMs);
  return {
    ...record,
    pausedAtMs: null,
    pausedRemainingMs: null,
    moduleStates: record.moduleStates.map((state) =>
      state.status === 'ACTIVE'
        ? {
            ...state,
            deadlineEpochMs:
              state.deadlineEpochMs === null ? null : state.deadlineEpochMs + pausedMs,
            pausedTotalMs: state.pausedTotalMs + pausedMs,
          }
        : state
    ),
    updatedAtMs: nowMs,
  };
}

export function submittedAnswersOf(record: AttemptRecord): SubmitPayload['answers'] {
  return Object.entries(record.answers).map(([questionId, answer]) => ({
    questionId,
    choiceKey: answer.choiceKey,
    flagged: answer.flagged,
    changeCount: answer.changeCount,
  }));
}

export function submittedModuleStatesOf(record: AttemptRecord): SubmittedModuleState[] {
  return record.moduleStates
    .filter((state) => state.status !== 'PENDING')
    .map((state) => ({
      moduleId: state.moduleId,
      status: state.status,
      startedAtMs: state.startedAtMs,
      submittedAtMs: state.submittedAtMs,
    }));
}

export function progressPayloadOf(
  record: AttemptRecord,
  moduleId: string,
  nowMs: number
): ProgressPayload {
  const state = stateOf(record, moduleId);
  return {
    moduleId,
    answers: submittedAnswersOf(record),
    // 不计时模块没有截止时间，不上报剩余时间
    remainingMs:
      state === null || state.deadlineEpochMs === null
        ? undefined
        : remainingMsOf(state, nowMs + record.clockOffsetMs),
    pausedMs: state?.pausedTotalMs ?? 0,
    moduleStates: submittedModuleStatesOf(record),
  };
}

export function submitPayloadOf(record: AttemptRecord, nowMs: number): SubmitPayload {
  return {
    attemptId: record.attemptId,
    answers: submittedAnswersOf(record),
    moduleStates: submittedModuleStatesOf(record),
    clientSubmittedAtMs: nowMs + record.clockOffsetMs,
  };
}

/** 事件先落本地队列，`seq` 在这里递增，重传时保持不变（见 12 章 5.2）。 */
export function appendEvent(
  record: AttemptRecord,
  event: Omit<ResponseEventInput, 'seq' | 'clientElapsedMs'>,
  nowMs: number
): AttemptRecord {
  const seq = record.lastSeq + 1;
  const clientElapsedMs = Math.max(0, nowMs + record.clockOffsetMs - record.startedAtMs);
  return {
    ...record,
    lastSeq: seq,
    pendingEvents: [...record.pendingEvents, { ...event, seq, clientElapsedMs }],
    updatedAtMs: nowMs,
  };
}

/**
 * 让记录落到一个可以答题的状态：优先恢复进行中的模块，否则从第一个未结束的模块开始。
 * 返回新开的模块标识，供调用方补一条 module_start 事件。
 */
export function prepareRecord(
  record: AttemptRecord,
  nowMs: number
): { record: AttemptRecord; startedModuleId: string | null } {
  if (record.submittedAtMs !== null) return { record, startedModuleId: null };

  const active = activeModuleState(record);
  if (active) {
    if (record.currentModuleId === active.moduleId) return { record, startedModuleId: null };
    return { record: { ...record, currentModuleId: active.moduleId, questionIndex: 0 }, startedModuleId: null };
  }

  const next = nextPendingModule(record);
  if (!next) return { record: { ...record, currentModuleId: null }, startedModuleId: null };

  const started = startModuleAt(record, next.id, nowMs);
  return { record: started, startedModuleId: next.id };
}

export function unansweredCount(record: AttemptRecord): number {
  return modulesOf(record)
    .flatMap((module) => module.questionIds)
    .filter((questionId) => !record.answers[questionId]?.choiceKey).length;
}
