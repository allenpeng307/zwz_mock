import type { SubmitResult } from '@satmock/contracts';
import { ApiError, api } from '../apiClient';
import { progressPayloadOf, submitPayloadOf, type AttemptRecord } from './attempt-record';

const PROGRESS_DELAY_MS = 500;
const EVENTS_DELAY_MS = 2000;
const EVENTS_BATCH_SIZE = 200;
const SUBMIT_RETRY_MS = [2000, 5000, 15000, 30000, 60000];

export type AttemptSyncDeps = {
  getRecord: () => AttemptRecord | null;
  applyRecord: (updater: (record: AttemptRecord) => AttemptRecord) => void;
  onSubmitted: (result: SubmitResult) => void;
  onUploadPending: () => void;
  onVoided: () => void;
};

export type AttemptSync = {
  start: () => void;
  scheduleProgress: () => void;
  scheduleEvents: () => void;
  flushEvents: () => Promise<void>;
  submit: () => void;
  dispose: () => void;
};

function isOnline(): boolean {
  return navigator.onLine;
}

export function createAttemptSync(deps: AttemptSyncDeps): AttemptSync {
  let progressTimer: number | null = null;
  let eventsTimer: number | null = null;
  let submitTimer: number | null = null;
  let submitRetryIndex = 0;
  let uploading = false;
  let disposed = false;
  let inFlightEvents = false;
  let inFlightProgress = false;

  const clearTimer = (timer: number | null): null => {
    if (timer !== null) window.clearTimeout(timer);
    return null;
  };

  async function sendProgress(): Promise<void> {
    if (inFlightProgress) return;
    const record = deps.getRecord();
    if (!record || record.submittedAtMs !== null) return;
    const moduleId = record.currentModuleId;
    if (!moduleId || !isOnline()) return;

    inFlightProgress = true;
    try {
      const ack = await api.saveProgress(
        record.attemptId,
        progressPayloadOf(record, moduleId, Date.now())
      );
      const nowMs = Date.now();
      deps.applyRecord((current) => {
        const serverStates = new Map(ack.moduleStates.map((state) => [state.moduleId, state]));
        return {
          ...current,
          clockOffsetMs: ack.serverNowMs - nowMs,
          moduleStates: current.moduleStates.map((state) => {
            const server = serverStates.get(state.moduleId);
            if (!server) return state;
            if (server.status === 'SUBMITTED' || server.status === 'LOCKED') {
              return state.status === 'SUBMITTED'
                ? state
                : {
                    ...state,
                    status: 'SUBMITTED',
                    submittedAtMs: server.submittedAtMs ?? state.submittedAtMs,
                  };
            }
            return state;
          }),
        };
      });
    } catch (error) {
      console.warn('进度同步失败，稍后重试', error);
    } finally {
      inFlightProgress = false;
    }
  }

  async function flushEvents(): Promise<void> {
    if (inFlightEvents) return;
    const record = deps.getRecord();
    if (!record || !isOnline()) return;
    const batch = record.pendingEvents.slice(0, EVENTS_BATCH_SIZE);
    if (batch.length === 0) return;

    inFlightEvents = true;
    try {
      await api.sendEvents(record.attemptId, { events: batch });
      const sent = new Set(batch.map((event) => event.seq));
      deps.applyRecord((current) => ({
        ...current,
        pendingEvents: current.pendingEvents.filter((event) => !sent.has(event.seq)),
      }));
    } catch (error) {
      console.warn('事件上传失败，保留在本地队列', error);
    } finally {
      inFlightEvents = false;
    }
  }

  function scheduleSubmitRetry(): void {
    if (disposed) return;
    const delay = SUBMIT_RETRY_MS[Math.min(submitRetryIndex, SUBMIT_RETRY_MS.length - 1)];
    submitRetryIndex += 1;
    submitTimer = clearTimer(submitTimer);
    submitTimer = window.setTimeout(() => {
      submitTimer = null;
      void uploadSubmit();
    }, delay);
  }

  async function uploadSubmit(): Promise<void> {
    if (uploading || disposed) return;
    const record = deps.getRecord();
    if (!record || record.submittedAtMs === null || record.uploadedAtMs !== null) return;
    if (!isOnline()) {
      deps.onUploadPending();
      return;
    }

    uploading = true;
    try {
      await flushEvents();
      const latest = deps.getRecord();
      if (!latest || latest.submittedAtMs === null) return;
      const result = await api.submitAttempt(submitPayloadOf(latest, Date.now()));
      deps.applyRecord((current) => ({ ...current, uploadedAtMs: Date.now() }));
      submitRetryIndex = 0;
      submitTimer = clearTimer(submitTimer);
      deps.onSubmitted(result);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'ATTEMPT_VOIDED') {
        deps.onVoided();
        return;
      }
      if (error instanceof ApiError && error.code === 'ALREADY_SUBMITTED') {
        deps.onUploadPending();
        return;
      }
      console.warn('交卷上传失败，稍后重试', error);
      deps.onUploadPending();
      scheduleSubmitRetry();
    } finally {
      uploading = false;
    }
  }

  function scheduleProgress(): void {
    if (disposed || progressTimer !== null) return;
    progressTimer = window.setTimeout(() => {
      progressTimer = null;
      void sendProgress();
    }, PROGRESS_DELAY_MS);
  }

  function scheduleEvents(): void {
    if (disposed || eventsTimer !== null) return;
    eventsTimer = window.setTimeout(() => {
      eventsTimer = null;
      void flushEvents();
    }, EVENTS_DELAY_MS);
  }

  function handleOnline(): void {
    void sendProgress();
    void flushEvents();
    const record = deps.getRecord();
    if (record && record.submittedAtMs !== null && record.uploadedAtMs === null) {
      submitRetryIndex = 0;
      void uploadSubmit();
    }
  }

  return {
    start() {
      window.addEventListener('online', handleOnline);
      const record = deps.getRecord();
      if (record && record.submittedAtMs !== null && record.uploadedAtMs === null) {
        void uploadSubmit();
      } else {
        void flushEvents();
      }
    },
    scheduleProgress,
    scheduleEvents,
    flushEvents,
    submit() {
      submitRetryIndex = 0;
      void uploadSubmit();
    },
    dispose() {
      disposed = true;
      window.removeEventListener('online', handleOnline);
      progressTimer = clearTimer(progressTimer);
      eventsTimer = clearTimer(eventsTimer);
      submitTimer = clearTimer(submitTimer);
    },
  };
}
