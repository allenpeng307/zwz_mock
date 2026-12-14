import { CloseOutlined, DownOutlined } from '@ant-design/icons';
import type { ChoiceKey, SubmitResult } from '@satmock/contracts';
import { Alert, Button, Card, Modal, Popover, Progress, Space, Tag, Typography } from 'antd';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AttemptQuestionCard } from '../../components/AttemptQuestionCard';
import { BookmarkIcon } from '../../components/BookmarkIcon';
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
import { formatCountdown } from '../../lib/labels';
import { reportApiError } from '../../lib/report-error';

export function AttemptPage() {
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
    const percent = stageIndex === 0 ? 20 : stageIndex === 1 ? 55 : 85;
    const steps = ['读取本机缓存', '下载答题数据', '写入本机并准备界面'];
    const slow = bootElapsedMs > 10_000;
    return (
      <div className="flex min-h-dvh items-center justify-center bg-white px-4">
        <Card className="w-full max-w-xl">
          <div className="space-y-4">
            <div>
              <Typography.Title level={4} className="!mb-1">
                正在准备你的试卷
              </Typography.Title>
              <Typography.Paragraph type="secondary" className="!mb-0">
                首次进入需要把整套题目下载到本机，之后刷新或断网都从本机读取。
              </Typography.Paragraph>
            </div>
            <Progress percent={percent} status="active" showInfo={false} />
            <ul className="space-y-1 text-sm">
              {steps.map((label, index) => (
                <li
                  key={label}
                  className={index <= stageIndex ? 'text-slate-900' : 'text-slate-400'}
                >
                  {index < stageIndex ? '已完成' : index === stageIndex ? '进行中' : '等待'} · {label}
                </li>
              ))}
            </ul>
            <Typography.Text type="secondary" className="text-xs">
              已用 {Math.round(bootElapsedMs / 1000)} 秒。请不要反复刷新或关闭本页面，刷新会让下载从头开始。
            </Typography.Text>
            {slow ? (
              <Alert
                type="info"
                showIcon
                message="下载时间较长，通常说明网络不稳定。可以先等待，或点击下方按钮重新加载。"
              />
            ) : null}
            <Space>
              <Button type="primary" onClick={() => setBootNonce((value) => value + 1)}>
                重新加载
              </Button>
              <Button onClick={() => navigate('/student')}>返回首页</Button>
            </Space>
          </div>
        </Card>
      </div>
    );
  }

  if (voided) {
    return (
      <div className="flex h-dvh items-center justify-center bg-white px-4">
        <Card className="w-full max-w-xl" title="答卷已作废">
          <Typography.Text>本套答卷已作废，请联系老师。</Typography.Text>
        </Card>
      </div>
    );
  }

  if (record && record.submittedAtMs !== null) {
    return (
      <div className="flex h-dvh items-center justify-center bg-white px-4">
        <Card className="w-full max-w-xl" title={record.examTitle}>
          <Space direction="vertical" size={12} className="w-full">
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
            <Space>
              {result !== null ? (
                <Button type="primary" onClick={() => navigate(`/student/attempts/${id}/report`)}>
                  查看报告
                </Button>
              ) : (
                <Button type="primary" loading={submitting} onClick={() => sync.submit()}>
                  重试上传
                </Button>
              )}
            </Space>
          </Space>
        </Card>
      </div>
    );
  }

  if (serverSubmitted) {
    return (
      <div className="flex h-dvh items-center justify-center bg-white px-4">
        <Card className="w-full max-w-xl" title="答卷已提交">
          <Space direction="vertical" size={12}>
            <Typography.Text>答卷已提交，等待老师发布报告。</Typography.Text>
            <Button type="primary" onClick={() => navigate(`/student/attempts/${id}/report`)}>
              查看报告
            </Button>
          </Space>
        </Card>
      </div>
    );
  }

  if (!record) {
    return (
      <div className="flex h-dvh items-center justify-center bg-white px-4">
        <Card className="w-full max-w-xl" title="无法加载答卷">
          <Space direction="vertical" size={12}>
            <Typography.Text>{bootError ?? '请确认网络连接后重新进入考试。'}</Typography.Text>
            <Space>
              <Button type="primary" onClick={() => setBootNonce((value) => value + 1)}>
                重新加载
              </Button>
              <Button onClick={() => navigate('/student')}>返回首页</Button>
            </Space>
          </Space>
        </Card>
      </div>
    );
  }

  const module = currentModuleOf(record);
  const moduleState = module ? stateOf(record, module.id) : null;

  if (!module || !moduleState) {
    return (
      <div className="flex h-dvh items-center justify-center bg-white px-4">
        <Card className="w-full max-w-xl">
          <Space direction="vertical" size={16} className="w-full">
            <Alert
              type="warning"
              showIcon
              message="本场考试时间已结束"
              description={`还有 ${unansweredCount(record)} 题未作答，答案不能再修改，请交卷。`}
            />
            <Button type="primary" loading={submitting} onClick={() => setConfirmOpen(true)}>
              交卷
            </Button>
          </Space>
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
        </Card>
      </div>
    );
  }

  const questionId = module.questionIds[record.questionIndex];
  const question = questionId ? record.questions[questionId] : undefined;
  if (!question || !questionId) {
    return <Card>当前模块没有可作答的题目。</Card>;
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

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-white">
      <header className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-4 px-6 pb-2 pt-4">
        <div className="flex min-w-0 flex-col gap-1 pt-1">
          <span className="truncate text-xs font-medium text-slate-500">{record.examTitle}</span>
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-base font-semibold text-slate-900">{module.title}</span>
            {record.examCode ? (
              <Tag color="purple" className="m-0">
                {record.examCode}
              </Tag>
            ) : null}
            {record.pausedAtMs !== null ? (
              <Tag color="gold" className="m-0">
                已暂停
              </Tag>
            ) : null}
            {online ? null : (
              <Tag color="orange" className="m-0">
                离线中
              </Tag>
            )}
          </div>
        </div>

        <div className="flex flex-col items-center">
          {untimed ? (
            <span className="text-[30px] font-semibold leading-none text-slate-900">不计时</span>
          ) : timerVisible ? (
            <span
              className={`text-[30px] font-semibold leading-none tabular-nums ${
                runningLow ? 'text-red-600' : 'text-slate-900'
              }`}
            >
              {formatCountdown(remainingMs)}
            </span>
          ) : (
            <span className="h-[30px]" />
          )}
          {untimed ? (
            <span className="mt-2 h-[22px]" />
          ) : (
            <button
              type="button"
              onClick={() => setTimerVisible((value) => !value)}
              className="mt-2 rounded-full border border-slate-400 px-3.5 py-0.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
            >
              {timerVisible ? 'Hide' : 'Unhide'}
            </button>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={() => setConfirmOpen(true)}
            className="rounded-full border border-slate-300 px-4 py-1.5 text-sm text-slate-700 transition hover:bg-slate-50"
          >
            交卷
          </button>
          <button
            type="button"
            onClick={() => setLeaveOpen(true)}
            className="rounded-full border border-slate-300 px-4 py-1.5 text-sm text-slate-700 transition hover:bg-slate-50"
          >
            离开
          </button>
        </div>
      </header>

      <div className="border-b border-dashed border-slate-300" />

      <div
        className={`grid min-h-0 flex-1 overflow-y-auto lg:overflow-hidden ${
          question.passageHtml ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'
        }`}
      >
        {question.passageHtml ? (
          <div className="max-h-[45vh] overflow-y-auto border-dashed border-slate-300 px-6 py-6 font-serif text-[17px] leading-8 text-slate-900 lg:h-full lg:max-h-none lg:border-r lg:py-8">
            <HtmlPreview html={question.passageHtml} className="whitespace-pre-line" />
          </div>
        ) : null}
        <div
          className={
            question.passageHtml
              ? 'px-6 py-6 lg:h-full lg:overflow-y-auto lg:py-8'
              : 'mx-auto h-full w-full max-w-3xl overflow-y-auto px-6 py-8'
          }
        >
          <div className="mb-6 flex items-center gap-3">
            <span className="flex h-7 w-7 items-center justify-center rounded-sm bg-slate-900 text-sm font-semibold text-white">
              {record.questionIndex + 1}
            </span>
            <button
              type="button"
              onClick={() => toggleFlag(questionId)}
              className="flex items-center gap-2 text-[15px] font-semibold transition hover:opacity-80"
            >
              <BookmarkIcon
                filled={currentFlagged}
                className={currentFlagged ? 'text-[18px] text-red-500' : 'text-[18px] text-slate-800'}
              />
              <span className={currentFlagged ? 'text-red-600' : 'text-slate-900'}>
                Mark for Review
              </span>
            </button>
          </div>
          <AttemptQuestionCard
            question={question}
            selected={record.answers[questionId]?.choiceKey ?? null}
            onSelect={(choiceKey) => selectChoice(questionId, choiceKey)}
            eliminated={eliminated[questionId] ?? []}
            onToggleEliminate={(choiceKey) => toggleEliminate(questionId, choiceKey)}
            showPassage={false}
          />
        </div>
      </div>

      <div className="border-t border-dashed border-slate-300" />
      <footer className="grid grid-cols-3 items-center px-6 py-3">
        <span className="justify-self-start truncate text-sm text-slate-700">{studentName}</span>
        <Popover
          open={navigatorOpen}
          onOpenChange={setNavigatorOpen}
          trigger="click"
          placement="top"
          arrow={false}
          content={
            <div className="w-[560px] max-w-[86vw]">
              <div className="relative mb-4">
                <span className="block text-center text-base font-semibold text-slate-900">
                  {module.title}
                </span>
                <button
                  type="button"
                  aria-label="关闭"
                  onClick={() => setNavigatorOpen(false)}
                  className="absolute -top-1 right-0 text-slate-500 transition hover:text-slate-800"
                >
                  <CloseOutlined />
                </button>
              </div>

              <div className="mb-4 flex flex-wrap items-center justify-center gap-5 border-b border-dashed border-slate-200 pb-3 text-xs text-slate-600">
                <span className="flex items-center gap-1.5">
                  <span className="inline-block h-3.5 w-3.5 rounded-sm border border-slate-400 ring-2 ring-slate-300 ring-offset-1" />
                  Current
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="inline-block h-3.5 w-3.5 rounded-sm border border-dashed border-blue-400 bg-white" />
                  Unanswered
                </span>
                <span className="flex items-center gap-1.5">
                  <BookmarkIcon filled className="text-sm text-red-500" />
                  For Review
                </span>
              </div>

              <div className="grid grid-cols-10 gap-2">
                {module.questionIds.map((itemId, index) => {
                  const answered = Boolean(record.answers[itemId]?.choiceKey);
                  const flagged = Boolean(record.answers[itemId]?.flagged);
                  const isCurrent = index === record.questionIndex;
                  const locked = !module.allowReview && index < record.questionIndex;
                  return (
                    <button
                      key={itemId}
                      type="button"
                      disabled={locked}
                      aria-label={`第 ${index + 1} 题${answered ? '，已作答' : '，未作答'}${flagged ? '，已标记待回看' : ''}`}
                      onClick={() => {
                        goTo(index);
                        setNavigatorOpen(false);
                      }}
                      className={`relative flex h-10 items-center justify-center rounded-md border text-sm font-medium transition ${
                        answered
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-blue-300 bg-white text-blue-700'
                      } ${isCurrent ? 'ring-2 ring-slate-400 ring-offset-1' : ''} ${
                        locked ? 'cursor-not-allowed opacity-40' : 'hover:border-blue-500'
                      }`}
                    >
                      {index + 1}
                      {flagged ? (
                        <BookmarkIcon
                          filled
                          className="absolute -right-1.5 -top-1.5 text-sm text-red-500 drop-shadow-sm"
                        />
                      ) : null}
                    </button>
                  );
                })}
              </div>

              <div className="mt-4 text-center text-xs text-slate-600">
                已答 {answeredInModule} / {module.questionIds.length} · 标记待回看 {flaggedInModule}
              </div>
            </div>
          }
        >
          <button
            type="button"
            className="flex items-center gap-2 justify-self-center rounded-full bg-slate-900 px-5 py-2 text-sm font-medium text-white transition hover:bg-slate-800"
          >
            Question {record.questionIndex + 1} of {module.questionIds.length}
            <DownOutlined className="text-[10px]" />
          </button>
        </Popover>
        <div className="flex items-center justify-self-end gap-2">
          {record.questionIndex > 0 && module.allowReview ? (
            <button
              type="button"
              onClick={() => goTo(record.questionIndex - 1)}
              className="rounded-full border border-slate-400 px-5 py-2 text-sm font-medium text-slate-800 transition hover:bg-slate-50"
            >
              Back
            </button>
          ) : null}
          <button
            type="button"
            disabled={record.questionIndex >= module.questionIds.length - 1}
            onClick={() => goTo(record.questionIndex + 1)}
            className="rounded-full bg-blue-600 px-5 py-2 text-sm font-medium text-white transition hover:bg-blue-700 disabled:bg-slate-300"
          >
            Next
          </button>
        </div>
      </footer>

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
            <Typography.Text>
              本模块不计时，离开后作答时长不受影响，下次进入从当前题目继续。
            </Typography.Text>
          ) : record.pauseOnExit ? (
            <Typography.Text>
              本套题设置为离开即暂停计时。确认离开后计时暂停，下次进入时从暂停处继续，剩余时间不会因为离场而减少。
            </Typography.Text>
          ) : (
            <Typography.Text>
              本套题为严格计时。确认离开后计时继续走，回来时剩余时间会相应减少，离场期间不会暂停。
            </Typography.Text>
          )}
          <Typography.Paragraph type="secondary" className="!mb-0 text-xs">
            离开动作会写入答卷事件记录，老师可在答卷详情中看到。
          </Typography.Paragraph>
        </div>
      </Modal>
    </div>
  );
}
