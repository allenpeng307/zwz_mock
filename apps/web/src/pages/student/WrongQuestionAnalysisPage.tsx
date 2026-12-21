import { CloseCircleFilled, DownOutlined } from '@ant-design/icons';
import type {
  AttemptReview,
  AttemptReviewModule,
  AttemptReviewQuestion,
} from '@satmock/contracts';
import { Button, Spin, Tag, message } from 'antd';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ExamCodeTag } from '../../components/ExamCodeTag';
import { HtmlPreview } from '../../components/HtmlPreview';
import { api } from '../../lib/apiClient';
import { formatDateTime, formatDurationMs } from '../../lib/labels';
import { reportApiError } from '../../lib/report-error';

function secondsText(ms: number | null): string {
  if (ms === null) return '—';
  return `${Math.max(0, Math.round(ms / 1000))} s`;
}

function WrongModuleGroup({
  module,
  questions,
  selectedQuestionId,
  onSelect,
}: {
  module: AttemptReviewModule;
  questions: Map<string, AttemptReviewQuestion>;
  selectedQuestionId: string;
  onSelect: (questionId: string) => void;
}) {
  const [open, setOpen] = useState(true);
  const wrongIds = module.questionIds.filter((questionId) => {
    const question = questions.get(questionId);
    return question !== undefined && !question.isCorrect;
  });
  if (wrongIds.length === 0) return null;

  return (
    <div className="mb-1.5">
      <button
        type="button"
        className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2.5 text-left hover:bg-slate-50"
        onClick={() => setOpen((value) => !value)}
      >
        <DownOutlined
          className={`text-xs text-slate-400 transition-transform ${open ? '' : '-rotate-90'}`}
        />
        <span className="min-w-0 flex-1 truncate text-[16px] font-semibold text-slate-800">
          {module.title}
        </span>
        <span className="shrink-0 text-xs text-slate-400">{wrongIds.length} 道错题</span>
      </button>
      {open
        ? wrongIds.map((questionId) => {
            const question = questions.get(questionId);
            if (!question) return null;
            const selected = questionId === selectedQuestionId;
            const changeTimes = Math.max(0, question.changeCount - 1);
            return (
              <button
                key={questionId}
                type="button"
                onClick={() => onSelect(questionId)}
                className={`flex w-full items-center gap-1.5 rounded-md py-2 pl-5 pr-2 text-left ${
                  selected ? 'bg-blue-100 text-blue-800' : 'hover:bg-slate-50'
                }`}
              >
                <span className="shrink-0 text-sm tabular-nums text-slate-500">
                  ({String(question.orderIndex).padStart(2, '0')})
                </span>
                <span className="w-14 shrink-0 text-sm tabular-nums text-slate-500">
                  {secondsText(question.timeSpentMs)}
                </span>
                <CloseCircleFilled className="text-lg text-red-500" />
                {changeTimes > 0 ? (
                  <span className="shrink-0 whitespace-nowrap rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-700">
                    修改{changeTimes}次
                  </span>
                ) : null}
              </button>
            );
          })
        : null}
    </div>
  );
}

function RevealChoiceRow({
  choiceKey,
  html,
  correct,
  mine,
  percent,
  count,
}: {
  choiceKey: string;
  html: string;
  correct: boolean;
  mine: boolean;
  percent: number;
  count: number;
}) {
  const wrongPick = mine && !correct;
  return (
    <div
      className={`flex items-start gap-3 rounded-lg border px-3.5 py-2.5 ${
        correct
          ? 'border-emerald-400 bg-emerald-50'
          : wrongPick
            ? 'border-red-300 bg-red-50'
            : 'border-slate-200 bg-white'
      }`}
    >
      <span
        className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-sm font-semibold ${
          correct
            ? 'border-emerald-500 bg-emerald-500 text-white'
            : wrongPick
              ? 'border-red-400 bg-red-400 text-white'
              : 'border-slate-300 bg-white text-slate-600'
        }`}
      >
        {choiceKey}
      </span>
      <div
        className="min-w-0 flex-1 text-[16px] leading-7 [&_.rich-content]:text-[16px] [&_.rich-content]:leading-7"
      >
        <HtmlPreview html={html} />
      </div>
      <span className="shrink-0 text-sm text-slate-500">
        {percent}%（{count}）
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1">
        {correct ? (
          <Tag color="green" className="m-0">
            正确答案
          </Tag>
        ) : null}
        {mine ? (
          <Tag color={correct ? 'green' : 'red'} className="m-0">
            你的选择
          </Tag>
        ) : null}
      </span>
    </div>
  );
}

function Trajectory({ question }: { question: AttemptReviewQuestion }) {
  return (
    <div className="rounded-lg border border-slate-200 p-4">
      <div className="text-base font-semibold text-slate-800">做题轨迹</div>
      <div className="mt-1.5 text-sm text-slate-500">
        时间为累计花费在该题上的秒数，重复进入同一题会累加
      </div>
      {question.changes.length === 0 ? (
        <div className="mt-2 text-base text-slate-500">没有作答记录</div>
      ) : (
        <div className="mt-4 flex items-start gap-3 overflow-x-auto pb-1">
          {question.changes.map((change, index) => {
            const isFinal = index === question.changes.length - 1;
            const finalCorrect = change.toChoice === question.correctChoiceKey;
            const tone = !isFinal
              ? 'border-slate-300 bg-white text-slate-700'
              : finalCorrect
                ? 'border-emerald-500 bg-emerald-500 text-white'
                : 'border-red-400 bg-red-400 text-white';
            return (
              <div key={`${change.atMs}-${index}`} className="flex items-center gap-3">
                {index > 0 ? <span className="text-lg text-slate-300">→</span> : null}
                <div className="flex flex-col items-center">
                  <span
                    className={`flex h-12 w-12 items-center justify-center rounded-full border text-base font-semibold ${tone}`}
                  >
                    {change.toChoice ?? '—'}
                  </span>
                  <span className="mt-1.5 whitespace-nowrap text-sm text-slate-600">
                    {`第 ${Math.max(0, Math.floor(change.questionElapsedMs / 1000))} 秒`}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Notice({ title, message }: { title: string; message: string }) {
  return (
    <div className="flex h-screen items-center justify-center bg-slate-50 p-6">
      <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white px-6 py-5 text-center">
        <div className="text-xl font-semibold text-slate-900">{title}</div>
        <div className="mt-3 text-slate-500">{message}</div>
      </div>
    </div>
  );
}

export function WrongQuestionAnalysisPage() {
  const { attemptId = '', questionId = '' } = useParams<{
    attemptId: string;
    questionId: string;
  }>();
  const navigate = useNavigate();
  const editorRef = useRef<HTMLDivElement | null>(null);
  const [review, setReview] = useState<AttemptReview | null>(null);
  const [reviewLoading, setReviewLoading] = useState(true);
  const [initialHtml, setInitialHtml] = useState('');
  const [editorReady, setEditorReady] = useState(false);
  const [analysisLoading, setAnalysisLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [formatState, setFormatState] = useState({
    bold: false,
    italic: false,
    underline: false,
  });

  const updateFormatState = useCallback(() => {
    const editor = editorRef.current;
    const empty = { bold: false, italic: false, underline: false };
    if (!editor) {
      setFormatState((prev) => (JSON.stringify(prev) === JSON.stringify(empty) ? prev : empty));
      return;
    }
    const selection = window.getSelection();
    const anchorNode = selection && selection.rangeCount > 0 ? selection.anchorNode : null;
    const inEditor = Boolean(anchorNode && editor.contains(anchorNode));
    if (!inEditor) {
      setFormatState((prev) => (JSON.stringify(prev) === JSON.stringify(empty) ? prev : empty));
      return;
    }
    const next = {
      bold: document.queryCommandState('bold'),
      italic: document.queryCommandState('italic'),
      underline: document.queryCommandState('underline'),
    };
    setFormatState((prev) =>
      prev.bold === next.bold &&
      prev.italic === next.italic &&
      prev.underline === next.underline
        ? prev
        : next
    );
  }, []);

  useEffect(() => {
    if (!attemptId) return;
    let cancelled = false;
    setReviewLoading(true);
    api
      .getStudentReview(attemptId)
      .then((value) => {
        if (cancelled) return;
        setReview(value);
      })
      .catch((error: unknown) => reportApiError(error, '加载错题详情失败'))
      .finally(() => {
        if (!cancelled) setReviewLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [attemptId]);

  useEffect(() => {
    const wrongQuestions = review?.questions.filter((question) => !question.isCorrect) ?? [];
    if (wrongQuestions.length === 0) return;
    if (!wrongQuestions.some((question) => question.questionId === questionId)) {
      navigate(`/student/wrong-questions/${attemptId}/${wrongQuestions[0].questionId}`, {
        replace: true,
      });
    }
  }, [review, attemptId, questionId, navigate]);

  useEffect(() => {
    if (!attemptId || !questionId) return;
    let cancelled = false;
    setEditorReady(false);
    setAnalysisLoading(true);
    api
      .getWrongQuestionAnalysis(attemptId, questionId)
      .then((value) => {
        if (cancelled) return;
        setInitialHtml(value.contentHtml);
        setDirty(false);
        setEditorReady(true);
      })
      .catch((error: unknown) => reportApiError(error, '加载错题分析失败'))
      .finally(() => {
        if (!cancelled) setAnalysisLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [attemptId, questionId]);

  useEffect(() => {
    if (!dirty) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  useEffect(() => {
    if (!editorReady) return;
    updateFormatState();
    document.addEventListener('selectionchange', updateFormatState);
    return () => document.removeEventListener('selectionchange', updateFormatState);
  }, [editorReady, attemptId, questionId, updateFormatState]);

  const questionById = new Map(
    (review?.questions ?? []).map((question) => [question.questionId, question])
  );
  const wrongQuestions = (review?.questions ?? []).filter((question) => !question.isCorrect);
  const selectedQuestion =
    wrongQuestions.find((question) => question.questionId === questionId) ?? null;
  const choiceStats = new Map(
    (selectedQuestion?.choiceStats ?? []).map((item) => [item.key, item])
  );

  const selectQuestion = (nextQuestionId: string) => {
    if (nextQuestionId === questionId) return;
    if (dirty && !window.confirm('当前错题分析还没有保存，确定切换题目吗？')) return;
    navigate(`/student/wrong-questions/${attemptId}/${nextQuestionId}`, { replace: true });
  };

  const runCommand = (command: string) => {
    const editor = editorRef.current;
    if (!editor) return;
    const selection = window.getSelection();
    const insideEditor = Boolean(
      selection &&
        selection.rangeCount > 0 &&
        selection.anchorNode &&
        editor.contains(selection.anchorNode)
    );
    if (!insideEditor) editor.focus();
    document.execCommand('styleWithCSS', false, 'false');
    document.execCommand(command, false);
    setDirty(true);
    updateFormatState();
  };

  const save = async () => {
    if (!editorRef.current) return;
    setSaving(true);
    try {
      const saved = await api.saveWrongQuestionAnalysis(attemptId, questionId, {
        contentHtml: editorRef.current.innerHTML,
      });
      if (editorRef.current) editorRef.current.innerHTML = saved.contentHtml;
      setInitialHtml(saved.contentHtml);
      setDirty(false);
      message.success(saved.analyzed ? '错题分析已保存' : '错题分析已清空');
    } catch (error) {
      reportApiError(error, '保存错题分析失败');
    } finally {
      setSaving(false);
    }
  };

  if (reviewLoading && review === null) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-50 text-slate-500">
        加载错题详情
      </div>
    );
  }

  if (review === null) {
    return <Notice title="错题分析" message="无法加载答卷详情" />;
  }

  if (!review.published) {
    return <Notice title={review.examTitle} message="报告尚未发布" />;
  }

  if (!review.showResult) {
    return <Notice title={review.examTitle} message="报告已发布，但本场不展示成绩" />;
  }

  if (wrongQuestions.length === 0) {
    return <Notice title={review.examTitle} message="本套卷没有错题" />;
  }

  if (selectedQuestion === null) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-50 text-slate-500">
        正在打开错题
      </div>
    );
  }

  const totalUsedMs = review.totalUsedMs;

  return (
    <div className="flex h-screen flex-col bg-slate-50 [&_.ant-tag]:text-[13px] [&_.ant-tag]:leading-6">
      <header className="flex items-center gap-4 border-b border-slate-200 bg-white px-6 py-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <div className="truncate text-2xl font-semibold text-slate-900">
              {review.examTitle}
            </div>
            {review.examCode ? (
              <ExamCodeTag code={review.examCode} className="m-0 shrink-0" />
            ) : null}
          </div>
          <div className="mt-1.5 text-sm text-slate-500">
            错题分析 · 开考 {formatDateTime(review.startedAt)} · 交卷{' '}
            {review.submittedAt ? formatDateTime(review.submittedAt) : '未交卷'} · 用时{' '}
            {formatDurationMs(totalUsedMs)}
          </div>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside className="w-60 shrink-0 overflow-y-auto border-r border-slate-200 bg-white p-2.5">
          <div className="px-2 py-1 text-xs font-semibold text-slate-400">
            本套卷错题（{wrongQuestions.length}）
          </div>
          {review.modules.map((module) => (
            <WrongModuleGroup
              key={module.moduleId}
              module={module}
              questions={questionById}
              selectedQuestionId={questionId}
              onSelect={selectQuestion}
            />
          ))}
        </aside>

        <main className="flex min-w-0 flex-1 gap-4 overflow-hidden p-5">
          <section className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-3.5">
              <span className="text-xl font-semibold text-slate-900">
                题目 {selectedQuestion.orderIndex}
              </span>
              <span className="text-sm text-slate-500">{selectedQuestion.moduleTitle}</span>
              {selectedQuestion.questionType ? (
                <Tag color="blue" className="m-0">
                  {selectedQuestion.questionType}
                </Tag>
              ) : null}
              {selectedQuestion.knowledgePoint ? (
                <Tag className="m-0">{selectedQuestion.knowledgePoint}</Tag>
              ) : null}
              <span className="ml-auto text-sm font-semibold text-red-500">回答错误</span>
              <span className="text-sm text-slate-500">
                本题用时 {secondsText(selectedQuestion.timeSpentMs)}
              </span>
            </div>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
              {selectedQuestion.passageHtml ? (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                  <div className="mb-2.5 flex items-center gap-2 text-sm font-semibold text-slate-600">
                    <span className="h-4 w-1 rounded bg-blue-500" />
                    阅读材料
                  </div>
                  <div className="whitespace-pre-line font-serif text-[17px] leading-8 text-slate-900 [&_.rich-content]:text-[17px] [&_.rich-content]:leading-8">
                    <HtmlPreview html={selectedQuestion.passageHtml} />
                  </div>
                </div>
              ) : (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-base text-slate-500">
                  本题没有阅读材料
                </div>
              )}

              <div className="rounded-lg border border-slate-200 p-4">
                <div className="mb-2 text-sm font-semibold text-slate-600">题干</div>
                <div className="text-[16px] leading-7 text-slate-800 [&_.rich-content]:text-[16px] [&_.rich-content]:leading-7">
                  <HtmlPreview html={selectedQuestion.stemHtml} />
                </div>
              </div>

              <div className="space-y-2.5">
                {selectedQuestion.choices.map((choice) => (
                  <RevealChoiceRow
                    key={choice.key}
                    choiceKey={choice.key}
                    html={choice.html}
                    correct={choice.key === selectedQuestion.correctChoiceKey}
                    mine={choice.key === selectedQuestion.myChoiceKey}
                    percent={choiceStats.get(choice.key)?.percent ?? 0}
                    count={choiceStats.get(choice.key)?.count ?? 0}
                  />
                ))}
              </div>

              <Trajectory question={selectedQuestion} />

              {!review.showCorrectAnswer ? (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-700">
                  本场报告未开启“展示正确答案”，因此正确答案标记不可见。
                </div>
              ) : null}
            </div>
          </section>

          <section className="flex w-[48%] min-w-[380px] max-w-[720px] shrink-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex shrink-0 flex-wrap items-center gap-2.5 border-b border-slate-100 pb-3">
              <span className="text-xl font-semibold text-slate-800">错题分析</span>
              <div className="ml-auto flex flex-wrap items-center gap-2">
                <Button
                  className={`wrong-analysis-tool${formatState.bold ? ' wrong-analysis-tool--active' : ''}`}
                  aria-pressed={formatState.bold}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => runCommand('bold')}
                >
                  <span className="text-lg font-bold">B</span>
                </Button>
                <Button
                  className={`wrong-analysis-tool${formatState.italic ? ' wrong-analysis-tool--active' : ''}`}
                  aria-pressed={formatState.italic}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => runCommand('italic')}
                >
                  <span className="text-lg italic">I</span>
                </Button>
                <Button
                  className={`wrong-analysis-tool${formatState.underline ? ' wrong-analysis-tool--active' : ''}`}
                  aria-pressed={formatState.underline}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => runCommand('underline')}
                >
                  <span className="text-lg underline">U</span>
                </Button>
              </div>
            </div>

            <div className="min-h-0 flex-1 py-4">
              {analysisLoading || !editorReady ? (
                <div className="flex h-full items-center justify-center">
                  <Spin tip="加载错题分析" />
                </div>
              ) : (
                <div
                  key={`${attemptId}:${questionId}`}
                  ref={editorRef}
                  className="wrong-analysis-editor h-full min-h-[380px] w-full overflow-y-auto rounded-2xl border border-slate-200 bg-slate-50/70 p-5 text-[18px] leading-8 text-slate-800 shadow-inner focus:border-blue-400 focus:bg-white"
                  contentEditable
                  suppressContentEditableWarning
                  data-placeholder="写完错题分析记得点击右下角保存"
                  onInput={() => {
                    setDirty(true);
                    updateFormatState();
                  }}
                  onPaste={(event) => {
                    event.preventDefault();
                    message.info('错题分析禁止粘贴内容');
                  }}
                  onDrop={(event) => event.preventDefault()}
                  onKeyDown={(event) => {
                    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'v') {
                      event.preventDefault();
                    }
                  }}
                  onKeyUp={updateFormatState}
                  onMouseUp={updateFormatState}
                  dangerouslySetInnerHTML={{ __html: initialHtml }}
                />
              )}
            </div>

            <div className="flex shrink-0 items-center gap-3 border-t border-slate-100 pt-4">
              <span className="text-sm text-slate-500">
                {dirty ? '有未保存的修改' : '已保存'}
              </span>
              <Button
                type="primary"
                size="large"
                className="wrong-analysis-save-btn ml-auto"
                loading={saving}
                disabled={analysisLoading || !editorReady}
                onClick={() => void save()}
              >
                保存
              </Button>
            </div>
          </section>
        </main>
      </div>

      {review.footerText ? (
        <div className="border-t border-slate-200 bg-white px-6 py-2.5 text-sm text-amber-700">
          {review.footerText}
        </div>
      ) : null}
    </div>
  );
}
