import { DownOutlined } from '@ant-design/icons';
import type { ChoiceKey, WrongPracticeSession } from '@satmock/contracts';
import { Button, Modal, Progress, Spin, message } from 'antd';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { BluebookNavigator } from '../../components/BluebookNavigator';
import { BluebookQuestionCard } from '../../components/BluebookQuestionCard';
import { ExamCodeTag } from '../../components/ExamCodeTag';
import { HighlightPaletteOverlay, HighlightToggleButton } from '../../components/HighlightControls';
import { HtmlPreview } from '../../components/HtmlPreview';
import { ApiError, api } from '../../lib/apiClient';
import { useAuthStore } from '../../lib/auth-store';
import type { AttemptRecord } from '../../lib/offline/attempt-record';
import { reportApiError } from '../../lib/report-error';
import { useHighlightTool } from '../../lib/use-highlight-tool';

function answerPayloadOf(
  questionIds: string[],
  answers: Record<string, ChoiceKey>
): { questionId: string; choiceKey: ChoiceKey }[] {
  return questionIds.flatMap((questionId) =>
    answers[questionId] ? [{ questionId, choiceKey: answers[questionId] }] : []
  );
}

export function WrongPracticePage() {
  const { id = '' } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const authUser = useAuthStore((state) => state.user);
  const studentName = authUser?.displayName ?? authUser?.username ?? '';
  const [session, setSession] = useState<WrongPracticeSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [bootNonce, setBootNonce] = useState(0);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, ChoiceKey>>({});
  const [eliminated, setEliminated] = useState<Record<string, ChoiceKey[]>>({});
  const [navigatorOpen, setNavigatorOpen] = useState(false);
  const [directionsOpen, setDirectionsOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const saveTimerRef = useRef<number | null>(null);
  const navigatorPanelRef = useRef<HTMLDivElement | null>(null);
  const navigatorButtonRef = useRef<HTMLButtonElement | null>(null);

  const module = session?.sections[0]?.modules[0] ?? null;
  const questionIds = useMemo(() => module?.questionIds ?? [], [module]);
  const currentQuestionId = questionIds[questionIndex] ?? null;
  const question = currentQuestionId ? session?.questions[currentQuestionId] : undefined;
  const highlightTool = useHighlightTool({ attemptId: id, questionKey: currentQuestionId });

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    api
      .getWrongPractice(id)
      .then((loaded) => {
        if (cancelled) return;
        if (loaded.status === 'SUBMITTED') {
          navigate(`/student/wrong-practices/${id}/result`, { replace: true });
          return;
        }
        setSession(loaded);
        const restored: Record<string, ChoiceKey> = {};
        for (const answer of loaded.answers) {
          if (answer.choiceKey !== null) restored[answer.questionId] = answer.choiceKey;
        }
        setAnswers(restored);
        setQuestionIndex(0);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        if (error instanceof ApiError) setLoadError(error.message);
        else {
          reportApiError(error, '加载错题练习失败');
          setLoadError('无法加载错题练习，请检查网络后重试。');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id, navigate, bootNonce]);

  useEffect(
    () => () => {
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    },
    []
  );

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

  const clearSaveTimer = useCallback(() => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
  }, []);

  const scheduleSave = useCallback(
    (nextAnswers: Record<string, ChoiceKey>) => {
      if (!id) return;
      clearSaveTimer();
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null;
        void api
          .saveWrongPracticeProgress(id, {
            answers: answerPayloadOf(questionIds, nextAnswers),
          })
          .catch((error: unknown) => console.warn('保存错题练习进度失败', error));
      }, 600);
    },
    [clearSaveTimer, id, questionIds]
  );

  const selectChoice = (questionId: string, choiceKey: ChoiceKey) => {
    if (submitting) return;
    if (answers[questionId] === choiceKey) return;
    const next = { ...answers, [questionId]: choiceKey };
    setAnswers(next);
    scheduleSave(next);
  };

  const toggleEliminate = (questionId: string, choiceKey: ChoiceKey) => {
    if (submitting) return;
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
    if (removing && answers[questionId] === choiceKey) {
      const next = { ...answers };
      delete next[questionId];
      setAnswers(next);
      scheduleSave(next);
    }
  };

  const submit = async () => {
    if (!session || submitting) return;
    setSubmitting(true);
    clearSaveTimer();
    try {
      const result = await api.submitWrongPractice(session.id, {
        answers: answerPayloadOf(questionIds, answers).map((answer) => ({
          questionId: answer.questionId,
          choiceKey: answer.choiceKey,
        })),
      });
      setConfirmOpen(false);
      navigate(`/student/wrong-practices/${session.id}/result`, {
        replace: true,
        state: { result },
      });
    } catch (error) {
      setSubmitting(false);
      if (error instanceof ApiError) message.error(error.message);
      else reportApiError(error, '提交错题练习失败');
    }
  };

  const leavePractice = async () => {
    if (!session || leaving) return;
    setLeaving(true);
    clearSaveTimer();
    try {
      await api.saveWrongPracticeProgress(session.id, {
        answers: answerPayloadOf(questionIds, answers),
      });
    } catch (error) {
      console.warn('离开前保存错题练习进度失败', error);
    } finally {
      setLeaving(false);
      setLeaveOpen(false);
      navigate('/student');
    }
  };

  if (loading && session === null) {
    return (
      <div className="flex h-dvh items-center justify-center bg-slate-100">
        <Spin size="large" tip="正在准备错题练习">
          <div className="h-24 w-48" />
        </Spin>
      </div>
    );
  }

  if (session === null) {
    return (
      <div className="flex h-dvh items-center justify-center bg-slate-100 px-4">
        <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
          <h1 className="text-xl font-semibold text-slate-900">无法加载错题练习</h1>
          <p className="mt-2 text-[15px] text-slate-600">{loadError ?? '请稍后重试。'}</p>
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

  if (!module || questionIds.length === 0) {
    return (
      <div className="flex h-dvh items-center justify-center bg-slate-100 px-4">
        <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
          <h1 className="text-xl font-semibold text-slate-900">本次练习没有题目</h1>
          <div className="mt-4">
            <Button type="primary" onClick={() => navigate('/student')}>
              返回首页
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (!question || !currentQuestionId) {
    return (
      <div className="flex h-dvh items-center justify-center bg-slate-100 px-4">
        <p className="text-base text-slate-500">当前题目不存在，请返回首页重新进入。</p>
      </div>
    );
  }

  const totalQuestions = questionIds.length;
  const questionNumber = questionIndex + 1;
  const answeredCount = questionIds.filter((questionId) => answers[questionId]).length;
  const unanswered = totalQuestions - answeredCount;
  const progressPercent =
    totalQuestions === 0 ? 0 : Math.round((answeredCount / totalQuestions) * 100);
  const bluebookAnswers: AttemptRecord['answers'] = Object.fromEntries(
    questionIds.map((questionId) => [
      questionId,
      {
        choiceKey: answers[questionId] ?? null,
        flagged: false,
        changeCount: answers[questionId] ? 1 : 0,
      },
    ])
  );
  const section = session.sections.find((item) =>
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
                <span className="shrink-0 rounded-full bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-800">
                  错题重做
                </span>
              </div>
              <p className="flex min-w-0 items-center gap-1.5 text-sm text-slate-500">
                <span className="truncate">
                  {section ? `${section.title} · ` : ''}
                  {session.examTitle}
                </span>
                {session.examCode ? (
                  <ExamCodeTag code={session.examCode} className="shrink-0" />
                ) : null}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:justify-end lg:justify-center">
            <span className="text-[30px] font-semibold leading-none text-slate-900">不计时</span>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:col-span-2 sm:justify-end lg:col-span-1 lg:justify-end">
            <HighlightToggleButton
              active={highlightTool.highlighterOn}
              onClick={highlightTool.toggleHighlighter}
            />
            <button
              type="button"
              aria-expanded={directionsOpen}
              aria-controls="wrong-practice-directions"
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
          id="wrong-practice-directions"
          className="shrink-0 border-b border-slate-300 bg-slate-50 px-5 py-4 lg:px-8"
        >
          <div className="mx-auto grid max-w-5xl gap-3 text-[15px] text-slate-700 md:grid-cols-[minmax(0,0.9fr)_minmax(0,1.4fr)]">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Directions · {module.title}
              </h2>
              <p className="mt-1 leading-7">
                {`本次错题练习共 ${totalQuestions} 题，不计时，可以返回前面已作答的题目检查或修改。`}
              </p>
            </div>
            <ul className="list-disc space-y-1 pl-5 leading-7">
              <li>只包含原套卷中你做错的题目，不生成新的套卷。</li>
              <li>从 A 到 D 中选出一个答案；再次点击其他选项可以更改答案。</li>
              <li>点击选项右侧的排除按钮可划掉该选项，再次点击恢复。</li>
              <li>本练习不计时，按自己的节奏完成即可；作答进度会自动保存。</li>
              <li>提交后会立即显示练习结果并保存到后台。</li>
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
        aria-valuenow={answeredCount}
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
              <span className="text-sm text-slate-500">错题重做 · 不计时</span>
            </div>

            <BluebookQuestionCard
              question={question}
              selected={answers[currentQuestionId] ?? null}
              onSelect={(choiceKey) => selectChoice(currentQuestionId, choiceKey)}
              eliminated={eliminated[currentQuestionId] ?? []}
              onToggleEliminate={(choiceKey) => toggleEliminate(currentQuestionId, choiceKey)}
              disabled={submitting}
            />
          </div>
        </section>
      </div>

      <footer className="relative z-20 grid shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 border-t-2 border-slate-900 bg-white px-4 py-3 lg:px-8">
        <div className="min-w-0 justify-self-start">
          <div className="truncate text-base font-medium text-slate-800">{studentName}</div>
          <div className="hidden truncate text-sm text-slate-500 sm:block">
            已答 {answeredCount} / {totalQuestions}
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
          {questionIndex > 0 ? (
            <button
              type="button"
              onClick={() => setQuestionIndex((index) => Math.max(0, index - 1))}
              className="rounded-full border-2 border-slate-900 px-4 py-2 text-base font-semibold text-slate-900 transition hover:bg-slate-100 sm:px-5"
            >
              Back
            </button>
          ) : null}
          <button
            type="button"
            disabled={questionIndex >= totalQuestions - 1}
            onClick={() =>
              setQuestionIndex((index) => Math.min(totalQuestions - 1, index + 1))
            }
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
            questionIds={questionIds}
            answers={bluebookAnswers}
            questionIndex={questionIndex}
            allowReview={module.allowReview}
            onJump={(index) => {
              setQuestionIndex(index);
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
        title="提交错题练习"
        open={confirmOpen}
        onCancel={() => setConfirmOpen(false)}
        onOk={() => void submit()}
        confirmLoading={submitting}
        okText="确认提交"
        cancelText="再检查一下"
      >
        {unanswered > 0
          ? `仍有 ${unanswered} 题未作答，提交后会立即显示练习结果并保存。`
          : '所有题目均已作答，提交后会立即显示练习结果并保存。'}
      </Modal>

      <Modal
        title="离开错题练习"
        open={leaveOpen}
        onCancel={() => setLeaveOpen(false)}
        onOk={() => void leavePractice()}
        confirmLoading={leaving}
        okText="确认离开"
        cancelText="继续答题"
      >
        本练习不计时，当前作答会自动保存，下次可以从错题练习继续。
      </Modal>
    </div>
  );
}
