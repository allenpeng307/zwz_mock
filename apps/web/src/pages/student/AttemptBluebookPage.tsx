import { DownOutlined } from '@ant-design/icons';
import type { ChoiceKey, SubmitResult } from '@satmock/contracts';
import { Alert, Button, Modal, Progress } from 'antd';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { BluebookNavigator } from '../../components/BluebookNavigator';
import { BluebookQuestionCard } from '../../components/BluebookQuestionCard';
import { BookmarkIcon } from '../../components/BookmarkIcon';
import {
  HighlightPaletteOverlay,
  HighlightToggleButton,
} from '../../components/HighlightControls';
import { ExamCodeTag } from '../../components/ExamCodeTag';
import { HtmlPreview } from '../../components/HtmlPreview';
import { ApiError, api } from '../../lib/apiClient';
import {
  appendEvent,
  clearAnswer,
  createRecord,
  currentModule as currentModuleOf,
  displayRemainingMsOf,
  findModule,
  finishModuleAt,
  markSubmitted,
  mergeServerResponse,
  nextPendingModule,
  pauseAt,
  prepareRecord,
  progressPayloadOf,
  remainingMsOf,
  resumeAt,
  setAnswer,
  setFlag,
  startModuleAt,
  stateOf,
  unansweredCount,
  type AttemptRecord,
} from '../../lib/offline/attempt-record';
import { useAuthStore } from '../../lib/auth-store';
import { deleteAttempt, readAttempt, writeAttempt } from '../../lib/offline/db';
import { clearPauseMarker, readPauseMarker, writePauseMarker } from '../../lib/offline/pause-marker';
import { createAttemptSync } from '../../lib/offline/sync';
import { useOnline } from '../../lib/offline/use-online';
import { formatCountdown, formatDuration } from '../../lib/labels';
import { reportApiError } from '../../lib/report-error';
import { useHighlightTool } from '../../lib/use-highlight-tool';

export function AttemptBluebookPage() {
  const { id = '' } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const online = useOnline();
  const authUser = useAuthStore((state) => state.user);
  const studentName = authUser?.displayName ?? authUser?.username ?? '';

  const [record, setRecord] = useState<AttemptRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [pendingUpload, setPendingUpload] = useState(false);
  const [result, setResult] = useState<SubmitResult | null>(null);
  const [serverSubmitted, setServerSubmitted] = useState(false);
  const [voided, setVoided] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [timerVisible, setTimerVisible] = useState(true);
  const [navigatorOpen, setNavigatorOpen] = useState(false);
  const [directionsOpen, setDirectionsOpen] = useState(false);
  // 排除选项是本机临时状态，不写答卷也不上报
  const [eliminated, setEliminated] = useState<Record<string, ChoiceKey[]>>({});
  const [bootStage, setBootStage] = useState<'cache' | 'download' | 'prepare'>('cache');
  const [bootElapsedMs, setBootElapsedMs] = useState(0);
  const [bootNonce, setBootNonce] = useState(0);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const recordRef = useRef<AttemptRecord | null>(null);
  const syncStartedRef = useRef(false);
  const lastViewRef = useRef<string | null>(null);
  const navigatorPanelRef = useRef<HTMLDivElement | null>(null);
  const navigatorButtonRef = useRef<HTMLButtonElement | null>(null);
  const recordQuestionId =
    record && record.currentModuleId
      ? findModule(record, record.currentModuleId)?.questionIds[record.questionIndex] ?? null
      : null;
  const highlightTool = useHighlightTool({ attemptId: id, questionKey: recordQuestionId });

  const applyRecord = useCallback((updater: (current: AttemptRecord) => AttemptRecord) => {
    const current = recordRef.current;
    if (!current) return;
    const next = updater(current);
    recordRef.current = next;
    setRecord(next);
    void writeAttempt(next);
  }, []);

  const sync = useMemo(
    () =>
      createAttemptSync({
        getRecord: () => recordRef.current,
        applyRecord,
        onSubmitted: (submitted) => {
          setResult(submitted);
          setSubmitting(false);
          setPendingUpload(false);
          clearPauseMarker(id);
          void deleteAttempt(id);
        },
        onUploadPending: () => {
          setPendingUpload(true);
          setSubmitting(false);
        },
        onVoided: () => {
          setVoided(true);
          setSubmitting(false);
        },
      }),
    [applyRecord, id]
  );

  const advance = useCallback(
    (moduleId: string, reason: 'timeout' | 'server') => {
      const nowMs = Date.now();
      setNavigatorOpen(false);
      setDirectionsOpen(false);
      applyRecord((current) => {
        let next = current;
        if (stateOf(next, moduleId)?.status !== 'SUBMITTED') {
          next = finishModuleAt(next, moduleId, nowMs);
          next = appendEvent(next, { type: 'module_submit', moduleId, payload: { reason } }, nowMs);
        }
        const pending = nextPendingModule(next);
        if (!pending) return { ...next, currentModuleId: null };
        next = startModuleAt(next, pending.id, nowMs);
        return appendEvent(next, { type: 'module_start', moduleId: pending.id }, nowMs);
      });
      sync.scheduleProgress();
      sync.scheduleEvents();
    },
    [applyRecord, sync]
  );

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    const startedAtMs = Date.now();
    setLoading(true);
    setBootError(null);
    setBootStage('cache');
    setBootElapsedMs(0);
    const tickTimer = window.setInterval(() => {
      if (!cancelled) setBootElapsedMs(Date.now() - startedAtMs);
    }, 250);

    void (async () => {
      try {
        const cached = await readAttempt(id);
        if (cancelled) return;
        // 关闭页面时暂停时间戳优先从同步写入的标记里补回来，再按暂停时长延长截止时间
        let restored = cached;
        if (restored) {
          const marker = readPauseMarker(id);
          if (restored.pausedAtMs === null && marker !== null) {
            restored = { ...restored, pausedAtMs: marker.pausedAtMs };
          }
          if (restored.pausedAtMs !== null) {
            restored = resumeAt(restored, Date.now());
            clearPauseMarker(id);
            await writeAttempt(restored);
          }
          if (cancelled) return;
          recordRef.current = restored;
          setRecord(restored);
        }

        if (!navigator.onLine) {
          if (!restored) setBootError('这台设备上没有本场考试的缓存，请连接网络后重新进入。');
          setLoading(false);
          if (restored && !syncStartedRef.current) {
            syncStartedRef.current = true;
            sync.start();
          }
          return;
        }

        // 先把本地时间线推给服务端，避免离线期间仍在计时的模块被服务端惰性结算掉
        if (restored && restored.submittedAtMs === null && restored.currentModuleId) {
          try {
            await api.saveProgress(
              id,
              progressPayloadOf(restored, restored.currentModuleId, Date.now())
            );
          } catch (error) {
            console.warn('进入考试前的时间线同步失败，继续拉取服务端状态', error);
          }
          if (cancelled) return;
        }

        setBootStage('download');
        const response = await api.getAttemptQuestions(id);
        if (cancelled) return;

        setBootStage('prepare');
        const nowMs = Date.now();
        const merged = restored
          ? mergeServerResponse(restored, response, nowMs)
          : createRecord(response, nowMs);
        const prepared = prepareRecord(resumeAt(merged, nowMs), nowMs);
        const next = prepared.startedModuleId
          ? appendEvent(
              prepared.record,
              { type: 'module_start', moduleId: prepared.startedModuleId },
              nowMs
            )
          : prepared.record;
        recordRef.current = next;
        setRecord(next);
        // 整套题目在这里落进 IndexedDB，之后刷新与断网都读本机这份
        await writeAttempt(next);
        if (cancelled) return;
        setLoading(false);
        if (!syncStartedRef.current) {
          syncStartedRef.current = true;
          sync.start();
        }
      } catch (error) {
        if (cancelled) return;
        if (error instanceof ApiError && error.code === 'ALREADY_SUBMITTED') {
          setServerSubmitted(true);
        } else if (error instanceof ApiError && error.code === 'ATTEMPT_VOIDED') {
          setVoided(true);
        } else {
          reportApiError(error, '加载答卷失败');
          setBootError('无法加载答卷，请检查网络后重试。');
          // 本机已经有缓存时继续按缓存作答，后台同步仍然要跑起来
          if (recordRef.current && !syncStartedRef.current) {
            syncStartedRef.current = true;
            sync.start();
          }
        }
        setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      window.clearInterval(tickTimer);
    };
  }, [id, sync, bootNonce]);

  // 加载期间拦住刷新，避免反复刷新把整份题目重复下载
  useEffect(() => {
    if (!loading) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [loading]);

  useEffect(() => {
    if (!record || record.submittedAtMs !== null) return;
    const timer = window.setInterval(() => setTick((value) => value + 1), 500);
    return () => window.clearInterval(timer);
  }, [record?.attemptId, record?.submittedAtMs]);

  useEffect(() => {
    const current = recordRef.current;
    if (!current || current.submittedAtMs !== null) return;
    // 暂停期间不结算，否则学生离开页面后模块会在后台被自动交卷
    if (current.pausedAtMs !== null) return;
    const moduleId = current.currentModuleId;
    if (!moduleId) return;
    const state = stateOf(current, moduleId);
    if (!state) return;
    if (state.status === 'SUBMITTED') {
      advance(moduleId, 'server');
      return;
    }
    // 不计时练习模式的模块不会因时间耗尽自动结束
    const currentModule = findModule(current, moduleId);
    if (currentModule && !currentModule.timed) return;
    if (remainingMsOf(state, Date.now() + current.clockOffsetMs) <= 0) {
      advance(moduleId, 'timeout');
    }
  }, [tick, record, advance]);

  useEffect(() => {
    const current = recordRef.current;
    if (!current || current.submittedAtMs !== null) return;
    const moduleId = current.currentModuleId;
    if (!moduleId) return;
    const module = findModule(current, moduleId);
    const questionId = module?.questionIds[current.questionIndex];
    if (!questionId) return;
    const viewKey = `${moduleId}:${questionId}`;
    if (lastViewRef.current === viewKey) return;
    lastViewRef.current = viewKey;
    const nowMs = Date.now();
    applyRecord((latest) =>
      appendEvent(latest, { type: 'question_view', moduleId, questionId }, nowMs)
    );
    sync.scheduleEvents();
  }, [record?.currentModuleId, record?.questionIndex, applyRecord, sync]);

  useEffect(() => {
    if (!id) return;

    const pauseNow = () => {
      const current = recordRef.current;
      if (!current || current.submittedAtMs !== null) return;
      const nowMs = Date.now();
      const paused = pauseAt(current, nowMs);
      if (paused === current) return;
      recordRef.current = paused;
      setRecord(paused);
      void writeAttempt(paused);
      // 同步写一份时间戳：关闭页面时 IndexedDB 可能来不及落盘
      writePauseMarker(id, nowMs);
      // 在线时同步告诉服务端，避免服务端把暂停中的模块判成超时
      if (navigator.onLine) void api.pauseAttempt(id).catch(() => undefined);
    };

    const resumeNow = () => {
      const current = recordRef.current;
      if (!current || current.pausedAtMs === null) return;
      const nowMs = Date.now();
      applyRecord((latest) => resumeAt(latest, nowMs));
      clearPauseMarker(id);
      sync.scheduleProgress();
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') pauseNow();
      else resumeNow();
    };
    const handlePageHide = () => pauseNow();

    // 关闭或刷新页面前强制确认；真正的暂停仍由 pagehide 落库，避免「取消关闭」时误暂停
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      const current = recordRef.current;
      if (!current || current.submittedAtMs !== null) return;
      const moduleId = current.currentModuleId;
      if (!moduleId) return;
      const module = findModule(current, moduleId);
      if (!module || !module.timed) return;
      event.preventDefault();
      event.returnValue = '';
    };

    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('beforeunload', handleBeforeUnload);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [id, applyRecord, sync]);

  useEffect(() => {
    if (!navigatorOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (navigatorPanelRef.current?.contains(target)) return;
      if (navigatorButtonRef.current?.contains(target)) return;
      setNavigatorOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setNavigatorOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [navigatorOpen]);

  const selectChoice = (questionId: string, choiceKey: ChoiceKey) => {
    const current = recordRef.current;
    if (!current || current.submittedAtMs !== null) return;
    const previous = current.answers[questionId]?.choiceKey ?? null;
    if (previous === choiceKey) return;
    const nowMs = Date.now();
    applyRecord((latest) =>
      appendEvent(
        setAnswer(latest, questionId, choiceKey, nowMs),
        {
          type: 'answer_change',
          moduleId: latest.currentModuleId,
          questionId,
          payload: { from: previous, to: choiceKey },
        },
        nowMs
      )
    );
    sync.scheduleProgress();
  };

  const toggleFlag = (questionId: string) => {
    const current = recordRef.current;
    if (!current || current.submittedAtMs !== null) return;
    const next = !(current.answers[questionId]?.flagged ?? false);
    const nowMs = Date.now();
    applyRecord((latest) =>
      appendEvent(
        setFlag(latest, questionId, next, nowMs),
        {
          type: 'flag_toggle',
          moduleId: latest.currentModuleId,
          questionId,
          payload: { flagged: next },
        },
        nowMs
      )
    );
    sync.scheduleProgress();
    sync.scheduleEvents();
  };

  const toggleEliminate = (questionId: string, choiceKey: ChoiceKey) => {
    const record = recordRef.current;
    if (!record || record.submittedAtMs !== null) return;
    const list = eliminated[questionId] ?? [];
    const removing = !list.includes(choiceKey);
    setEliminated((current) => {
      const currentList = current[questionId] ?? [];
      return {
        ...current,
        [questionId]: removing
          ? [...currentList, choiceKey]
          : currentList.filter((item) => item !== choiceKey),
      };
    });
    // 划掉已选中的选项时同时清空答案，避免出现「已排除却是当前答案」
    if (removing && record.answers[questionId]?.choiceKey === choiceKey) {
      const nowMs = Date.now();
      applyRecord((latest) =>
        appendEvent(
          clearAnswer(latest, questionId, nowMs),
          {
            type: 'answer_change',
            moduleId: latest.currentModuleId,
            questionId,
            payload: { from: choiceKey, to: null },
          },
          nowMs
        )
      );
      sync.scheduleProgress();
    }
  };

  const goTo = (index: number) => {
    const current = recordRef.current;
    if (!current) return;
    const module = currentModuleOf(current);
    if (!module) return;
    const clamped = Math.max(0, Math.min(index, module.questionIds.length - 1));
    applyRecord((latest) => ({ ...latest, questionIndex: clamped, updatedAtMs: Date.now() }));
  };

  const submit = () => {
    const current = recordRef.current;
    if (!current || current.submittedAtMs !== null) return;
    setSubmitting(true);
    const nowMs = Date.now();
    applyRecord((latest) =>
      markSubmitted(appendEvent(latest, { type: 'attempt_submit' }, nowMs), nowMs)
    );
    setConfirmOpen(false);
    sync.submit();
  };

  const leaveExam = () => {
    const current = recordRef.current;
    const nowMs = Date.now();
    if (!current || current.submittedAtMs !== null) {
      window.close();
      return;
    }
    setLeaving(true);
    applyRecord((latest) =>
      appendEvent(
        latest,
        {
          type: 'attempt_leave',
          moduleId: latest.currentModuleId,
          payload: { pauseOnExit: latest.pauseOnExit },
        },
        nowMs
      )
    );
    if (current.pauseOnExit) {
      const paused = pauseAt(recordRef.current ?? current, nowMs);
      recordRef.current = paused;
      setRecord(paused);
      void writeAttempt(paused);
      writePauseMarker(id, nowMs);
      if (navigator.onLine) void api.pauseAttempt(id).catch(() => undefined);
    }
    sync.scheduleProgress();
    void sync.flushEvents().finally(() => {
      window.setTimeout(() => {
        window.close();
        // 浏览器拒绝关闭手工打开的标签页时回到学生首页
        window.setTimeout(() => navigate('/student'), 600);
      }, 150);
    });
  };

  if (loading && !record) {
    const stageIndex = bootStage === 'cache' ? 0 : bootStage === 'download' ? 1 : 2;
    const steps = ['读取本机缓存', '下载答题数据', '写入本机并准备界面'];
    const slow = bootElapsedMs > 10_000;
    return (
      <div className="flex min-h-dvh items-center justify-center bg-slate-100 px-4">
        <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
          <div className="mb-5 flex items-start gap-3">
            <span
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-900 text-lg font-bold text-white"
              style={{ fontFamily: '"Songti SC", STSong, SimSun, serif' }}
            >
              翥
            </span>
            <div>
              <h1 className="text-xl font-semibold text-slate-900">正在准备你的试卷</h1>
              <p className="mt-1 text-[15px] text-slate-500">
                首次进入需要把整套题目下载到本机，之后刷新或断网都从本机读取。
              </p>
            </div>
          </div>
          <Progress
            percent={stageIndex === 0 ? 20 : stageIndex === 1 ? 55 : 85}
            status="active"
            showInfo={false}
          />
          <ul className="mt-4 space-y-1.5 text-[15px]">
            {steps.map((label, index) => (
              <li key={label} className={index <= stageIndex ? 'text-slate-900' : 'text-slate-400'}>
                {index < stageIndex ? '已完成' : index === stageIndex ? '进行中' : '等待'} · {label}
              </li>
            ))}
          </ul>
          <p className="mt-4 text-sm text-slate-500">
            已用 {Math.round(bootElapsedMs / 1000)} 秒。请不要反复刷新或关闭本页面，刷新会让下载从头开始。
          </p>
          {slow ? (
            <Alert
              className="mt-4"
              type="info"
              showIcon
              message="下载时间较长，通常说明网络不稳定。可以先等待，或点击下方按钮重新加载。"
            />
          ) : null}
          <div className="mt-5 flex flex-wrap gap-2">
            <Button type="primary" onClick={() => setBootNonce((value) => value + 1)}>
              重新加载
            </Button>
            <Button onClick={() => navigate('/student')}>返回首页</Button>
          </div>
        </div>
      </div>
    );
  }

  if (voided) {
    return (
      <div className="flex h-dvh items-center justify-center bg-slate-100 px-4">
        <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
          <h1 className="text-xl font-semibold text-slate-900">答卷已作废</h1>
          <p className="mt-2 text-[15px] text-slate-600">本套答卷已作废，请联系老师。</p>
        </div>
      </div>
    );
  }

  if (record && record.submittedAtMs !== null) {
    return (
      <div className="flex h-dvh items-center justify-center bg-slate-100 px-4">
        <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
          <h1 className="text-xl font-semibold text-slate-900">{record.examTitle}</h1>
          <div className="mt-4 space-y-3">
            {result !== null ? (
              <Alert
                type="success"
                showIcon
                message="已交卷"
                description="答卷已上传，等待老师发布报告后查看成绩。"
              />
            ) : (
              <Alert
                type="warning"
                showIcon
                message={pendingUpload ? '答卷已保存在本机，等待上传' : '正在上传答卷'}
                description={
                  online
                    ? '网络恢复后会自动上传，你也可以手动重试。'
                    : '当前处于离线状态，联网后会自动上传。'
                }
              />
            )}
            <div>
              {result !== null ? (
                <Button
                  type="primary"
                  onClick={() => navigate(`/student/attempts/${id}/report`)}
                >
                  查看报告
                </Button>
              ) : (
                <Button type="primary" loading={submitting} onClick={() => sync.submit()}>
                  重试上传
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (serverSubmitted) {
    return (
      <div className="flex h-dvh items-center justify-center bg-slate-100 px-4">
        <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
          <h1 className="text-xl font-semibold text-slate-900">答卷已提交</h1>
          <p className="mt-2 text-[15px] text-slate-600">答卷已提交，等待老师发布报告。</p>
          <div className="mt-4">
            <Button type="primary" onClick={() => navigate(`/student/attempts/${id}/report`)}>
              查看报告
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (!record) {
    return (
      <div className="flex h-dvh items-center justify-center bg-slate-100 px-4">
        <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
          <h1 className="text-xl font-semibold text-slate-900">无法加载答卷</h1>
          <p className="mt-2 text-[15px] text-slate-600">
            {bootError ?? '请确认网络连接后重新进入考试。'}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button type="primary" onClick={() => setBootNonce((value) => value + 1)}>
              重新加载
            </Button>
            <Button onClick={() => navigate('/student')}>返回首页</Button>
          </div>
        </div>
      </div>
    );
  }

  const module = currentModuleOf(record);
  const moduleState = module ? stateOf(record, module.id) : null;

  if (!module || !moduleState) {
    return (
      <div className="flex h-dvh items-center justify-center bg-slate-100 px-4">
        <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
          <div className="space-y-4">
            <Alert
              type="warning"
              showIcon
              message="本场考试时间已结束"
              description={`还有 ${unansweredCount(record)} 题未作答，答案不能再修改，请交卷。`}
            />
            <Button type="primary" loading={submitting} onClick={() => setConfirmOpen(true)}>
              交卷
            </Button>
          </div>
          <Modal
            title="确认交卷"
            open={confirmOpen}
            onCancel={() => setConfirmOpen(false)}
            onOk={submit}
            confirmLoading={submitting}
            okText="确认交卷"
            cancelText="再检查一下"
          >
            {unansweredCount(record) > 0
              ? `仍有 ${unansweredCount(record)} 题未作答，交卷后不能修改。`
              : '所有题目均已作答，交卷后不能修改。'}
          </Modal>
        </div>
      </div>
    );
  }

  const questionId = module.questionIds[record.questionIndex];
  const question = questionId ? record.questions[questionId] : undefined;
  if (!question || !questionId) {
    return (
      <div className="flex h-dvh items-center justify-center bg-slate-100 px-4">
        <p className="text-base text-slate-500">当前模块没有可作答的题目。</p>
      </div>
    );
  }

  const untimed = !module.timed;
  const remainingMs = displayRemainingMsOf(record, moduleState, Date.now() + record.clockOffsetMs);
  const runningLow = !untimed && remainingMs <= 60_000;
  const answeredInModule = module.questionIds.filter(
    (item) => record.answers[item]?.choiceKey
  ).length;
  const unanswered = unansweredCount(record);
  const currentFlagged = Boolean(record.answers[questionId]?.flagged);
  const flaggedInModule = module.questionIds.filter(
    (item) => record.answers[item]?.flagged
  ).length;
  const totalQuestions = module.questionIds.length;
  const questionNumber = record.questionIndex + 1;
  const progressPercent =
    totalQuestions === 0 ? 0 : Math.round((answeredInModule / totalQuestions) * 100);
  const section = record.sections.find((item) =>
    item.modules.some((entry) => entry.id === module.id)
  );

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-white text-slate-900">
      <header className="shrink-0 border-b-2 border-slate-900 bg-white">
        <div className="grid items-center gap-3 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_auto] lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <span
              className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-900 text-lg font-bold text-white sm:flex"
              style={{ fontFamily: '"Songti SC", STSong, SimSun, serif' }}
            >
              翥
            </span>
            <div className="min-w-0">
              <div className="flex min-w-0 items-center gap-2">
                <h1 className="truncate text-[17px] font-semibold text-slate-900">
                  {module.title}
                </h1>
                {record.pausedAtMs !== null ? (
                  <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                    已暂停
                  </span>
                ) : null}
                {online ? null : (
                  <span className="shrink-0 rounded-full bg-orange-100 px-2 py-0.5 text-xs font-medium text-orange-800">
                    离线中
                  </span>
                )}
              </div>
              <p className="flex min-w-0 items-center gap-1.5 text-sm text-slate-500">
                <span className="truncate">
                  {section ? `${section.title} · ` : ''}
                  {record.examTitle}
                </span>
                {record.examCode ? (
                  <ExamCodeTag code={record.examCode} className="shrink-0" />
                ) : null}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:justify-end lg:justify-center">
            {untimed ? (
              <span className="text-[30px] font-semibold leading-none text-slate-900">不计时</span>
            ) : (
              <>
                {timerVisible ? (
                  <span
                    className={`text-[32px] font-semibold leading-none tabular-nums ${
                      runningLow ? 'text-red-600' : 'text-slate-900'
                    }`}
                  >
                    {formatCountdown(remainingMs)}
                  </span>
                ) : (
                  <span className="flex h-[32px] items-center text-base font-medium text-slate-400">
                    计时已隐藏
                  </span>
                )}
                <button
                  type="button"
                  aria-label={timerVisible ? '隐藏倒计时' : '显示倒计时'}
                  onClick={() => setTimerVisible((value) => !value)}
                  className="rounded-full border border-slate-400 px-3 py-1 text-sm font-medium text-slate-700 transition hover:border-slate-700 hover:bg-slate-50"
                >
                  {timerVisible ? 'Hide' : 'Show'}
                </button>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:col-span-2 sm:justify-end lg:col-span-1 lg:justify-end">
            <HighlightToggleButton
              active={highlightTool.highlighterOn}
              onClick={highlightTool.toggleHighlighter}
            />
            <button
              type="button"
              aria-expanded={directionsOpen}
              aria-controls="bluebook-directions"
              onClick={() => setDirectionsOpen((value) => !value)}
              className={`rounded-full border px-4 py-1.5 text-[15px] font-medium transition ${
                directionsOpen
                  ? 'border-slate-900 bg-slate-900 text-white hover:bg-slate-800'
                  : 'border-slate-400 text-slate-800 hover:border-slate-900 hover:bg-slate-50'
              }`}
            >
              {directionsOpen ? 'Hide Directions' : 'Show Directions'}
            </button>
            <button
              type="button"
              onClick={() => setConfirmOpen(true)}
              className="rounded-full border border-slate-400 px-4 py-1.5 text-[15px] font-medium text-slate-800 transition hover:border-slate-900 hover:bg-slate-50"
            >
              交卷
            </button>
            <button
              type="button"
              onClick={() => setLeaveOpen(true)}
              className="rounded-full border border-slate-400 px-4 py-1.5 text-[15px] font-medium text-slate-800 transition hover:border-slate-900 hover:bg-slate-50"
            >
              离开
            </button>
          </div>
        </div>
      </header>

      {directionsOpen ? (
        <section
          id="bluebook-directions"
          className="shrink-0 border-b border-slate-300 bg-slate-50 px-5 py-4 lg:px-8"
        >
          <div className="mx-auto grid max-w-5xl gap-3 text-[15px] text-slate-700 md:grid-cols-[minmax(0,0.9fr)_minmax(0,1.4fr)]">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Directions · {module.title}
              </h2>
              <p className="mt-1 leading-7">
                {`本模块共 ${totalQuestions} 题，${untimed ? '不计时' : `限时 ${formatDuration(module.durationSec)}`}。${
                  module.allowReview
                    ? '可以返回前面已作答的题目检查或修改。'
                    : '进入下一题后不能返回检查。'
                }`}
              </p>
            </div>
            <ul className="list-disc space-y-1 pl-5 leading-7">
              <li>从 A 到 D 中选出一个答案；再次点击其他选项可以更改答案。</li>
              <li>
                点击选项右侧的排除按钮可划掉该选项，再次点击恢复；排除已选中的选项会清空该题答案。
              </li>
              <li>
                {untimed
                  ? '本模块不计时，按自己的节奏完成即可。'
                  : '倒计时归零后自动结束本模块；剩余 1 分钟时倒计时会变红。'}
              </li>
              <li>
                {untimed
                  ? '离开页面后可以从当前题目继续。'
                  : record.pauseOnExit
                    ? '离开页面时计时暂停，返回后从暂停处继续，剩余时间不会减少。'
                    : '离开页面时计时继续，返回后剩余时间会相应减少。'}
              </li>
              <li>
                使用 Mark for Review 标记题目，交卷前可通过底部 Question Navigator 查看已答、未答与标记情况。
              </li>
              <li>
                点击右上角 Highlight 后可拖选阅读材料、题干或选项文字创建高亮；点击已有高亮可切换颜色、添加下划线或删除。
              </li>
            </ul>
          </div>
        </section>
      ) : null}

      <div
        className="h-1 w-full shrink-0 bg-slate-100"
        role="progressbar"
        aria-label="已答题目进度"
        aria-valuemin={0}
        aria-valuemax={totalQuestions}
        aria-valuenow={answeredInModule}
      >
        <div
          className="h-full bg-blue-700 transition-[width] duration-300"
          style={{ width: `${progressPercent}%` }}
        />
      </div>

      <div
        ref={highlightTool.contentRootRef}
        onClickCapture={highlightTool.contentClickCapture}
        className={`flex min-h-0 flex-1 overflow-hidden ${
          question.passageHtml ? 'flex-col lg:flex-row' : ''
        }`}
      >
        {question.passageHtml ? (
          <section
            aria-label="阅读材料"
            className="max-h-[38vh] min-h-0 shrink-0 overflow-y-auto border-b border-slate-300 bg-slate-50 px-6 py-5 font-serif text-[19px] leading-9 text-slate-900 [&_.rich-content]:text-[19px] [&_.rich-content]:leading-9 lg:max-h-none lg:h-full lg:w-1/2 lg:border-b-0 lg:border-r lg:px-10 lg:py-8"
          >
            <div data-highlight-scope="passage">
              <HtmlPreview html={question.passageHtml} className="whitespace-pre-line" />
            </div>
          </section>
        ) : null}

        <section
          aria-label="题目"
          className={`min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-8 lg:py-8 ${
            question.passageHtml ? 'lg:px-10' : ''
          }`}
        >
          <div className={question.passageHtml ? '' : 'mx-auto w-full max-w-3xl'}>
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-900 text-base font-semibold text-white">
                  {questionNumber}
                </span>
                <span className="text-[15px] font-medium text-slate-600">
                  Question {questionNumber} of {totalQuestions}
                </span>
              </div>
              <button
                type="button"
                aria-pressed={currentFlagged}
                onClick={() => toggleFlag(questionId)}
                className={`flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-[15px] font-medium transition ${
                  currentFlagged
                    ? 'border-red-300 bg-red-50 text-red-700 hover:bg-red-100'
                    : 'border-slate-300 text-slate-700 hover:border-slate-500 hover:bg-slate-50'
                }`}
              >
                <BookmarkIcon
                  filled={currentFlagged}
                  className={`text-[18px] ${currentFlagged ? 'text-red-600' : 'text-slate-600'}`}
                />
                Mark for Review
              </button>
            </div>

            <BluebookQuestionCard
              question={question}
              selected={record.answers[questionId]?.choiceKey ?? null}
              onSelect={(choiceKey) => selectChoice(questionId, choiceKey)}
              eliminated={eliminated[questionId] ?? []}
              onToggleEliminate={(choiceKey) => toggleEliminate(questionId, choiceKey)}
            />
          </div>
        </section>
      </div>

      <footer className="relative z-20 grid shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 border-t-2 border-slate-900 bg-white px-4 py-3 lg:px-8">
        <div className="min-w-0 justify-self-start">
          <div className="truncate text-base font-medium text-slate-800">{studentName}</div>
          <div className="hidden truncate text-sm text-slate-500 sm:block">
            已答 {answeredInModule} / {totalQuestions} · 标记待回看 {flaggedInModule}
          </div>
        </div>

        <button
          ref={navigatorButtonRef}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={navigatorOpen}
          onClick={() => setNavigatorOpen((value) => !value)}
          className="flex items-center gap-2 justify-self-center rounded-full border-2 border-slate-900 bg-white px-4 py-2 text-base font-semibold text-slate-900 transition hover:bg-slate-100 sm:px-5"
        >
          Question {questionNumber} of {totalQuestions}
          <DownOutlined className="text-xs" />
        </button>

        <div className="flex items-center justify-self-end gap-2">
          {record.questionIndex > 0 && module.allowReview ? (
            <button
              type="button"
              onClick={() => goTo(record.questionIndex - 1)}
              className="rounded-full border-2 border-slate-900 px-4 py-2 text-base font-semibold text-slate-900 transition hover:bg-slate-100 sm:px-5"
            >
              Back
            </button>
          ) : null}
          <button
            type="button"
            disabled={record.questionIndex >= totalQuestions - 1}
            onClick={() => goTo(record.questionIndex + 1)}
            className="rounded-full border-2 border-slate-900 bg-slate-900 px-4 py-2 text-base font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400 sm:px-5"
          >
            Next
          </button>
        </div>
      </footer>

      {navigatorOpen ? (
        <div
          ref={navigatorPanelRef}
          className="fixed bottom-[92px] left-1/2 z-40 w-[min(94vw,640px)] -translate-x-1/2"
        >
          <BluebookNavigator
            moduleTitle={module.title}
            questionIds={module.questionIds}
            answers={record.answers}
            questionIndex={record.questionIndex}
            allowReview={module.allowReview}
            onJump={(index) => {
              goTo(index);
              setNavigatorOpen(false);
            }}
            onClose={() => setNavigatorOpen(false)}
          />
        </div>
      ) : null}

      <HighlightPaletteOverlay
        activeHighlight={highlightTool.activeHighlight}
        palettePos={highlightTool.palettePos}
        paletteRef={highlightTool.paletteRef}
        onColorChange={highlightTool.onColorChange}
        onToggleUnderline={highlightTool.onToggleUnderline}
        onDelete={highlightTool.onDelete}
      />

      <Modal
        title="确认交卷"
        open={confirmOpen}
        onCancel={() => setConfirmOpen(false)}
        onOk={submit}
        confirmLoading={submitting}
        okText="确认交卷"
        cancelText="再检查一下"
      >
        {unanswered > 0
          ? `仍有 ${unanswered} 题未作答，交卷后不能修改。`
          : '所有题目均已作答，交卷后不能修改。'}
      </Modal>

      <Modal
        title="离开考试"
        open={leaveOpen}
        onCancel={() => setLeaveOpen(false)}
        onOk={leaveExam}
        confirmLoading={leaving}
        okText="确认离开"
        cancelText="继续答题"
        okButtonProps={{ danger: true }}
      >
        <div className="space-y-2">
          {untimed ? (
            <p className="text-[15px] text-slate-800">
              本模块不计时，离开后作答时长不受影响，下次进入从当前题目继续。
            </p>
          ) : record.pauseOnExit ? (
            <p className="text-[15px] text-slate-800">
              本套题设置为离开即暂停计时。确认离开后计时暂停，下次进入时从暂停处继续，剩余时间不会因为离场而减少。
            </p>
          ) : (
            <p className="text-[15px] text-slate-800">
              本套题为严格计时。确认离开后计时继续走，回来时剩余时间会相应减少，离场期间不会暂停。
            </p>
          )}
          <p className="text-sm text-slate-500">
            离开动作会写入答卷事件记录，老师可在答卷详情中看到。
          </p>
        </div>
      </Modal>
    </div>
  );
}
