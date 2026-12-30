import {
  CheckCircleFilled,
  CheckOutlined,
  CloseCircleFilled,
  CloseOutlined,
  DownOutlined,
  FileTextOutlined,
} from '@ant-design/icons';
import type { AttemptReview, AttemptReviewModule, AttemptReviewQuestion } from '@satmock/contracts';
import { Switch, Tag, message } from 'antd';
import type { ReactNode, PointerEvent as ReactPointerEvent } from 'react';
import { useEffect, useRef, useState } from 'react';
import { ExamCodeTag } from './ExamCodeTag';
import {
  HighlightPaletteOverlay,
  HighlightToggleButton,
} from './HighlightControls';
import { HtmlPreview } from './HtmlPreview';
import { ReviewDictionaryPopup } from './ReviewDictionaryPopup';
import {
  ATTEMPT_STATUS_LABELS,
  difficultyLabel,
  formatDateTime,
  formatDurationMs,
  formatPercent,
} from '../lib/labels';
import { useHighlightTool } from '../lib/use-highlight-tool';

function secondsText(ms: number | null): string {
  if (ms === null) return '—';
  return `${Math.max(0, Math.round(ms / 1000))} s`;
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-slate-50 px-3.5 py-3">
      <div className="text-sm text-slate-500">{label}</div>
      <div className="mt-1 text-lg font-semibold text-slate-800">{value}</div>
    </div>
  );
}

function ReviewText({
  html,
  scope,
  className,
}: {
  html: string;
  scope: string;
  className: string;
}) {
  return (
    <div data-highlight-scope={scope} className={className}>
      <HtmlPreview html={html} />
    </div>
  );
}

function ModuleGroup({
  module,
  questions,
  selectedQuestionId,
  onSelect,
}: {
  module: AttemptReviewModule;
  questions: Map<string, AttemptReviewQuestion>;
  selectedQuestionId: string | null;
  onSelect: (questionId: string) => void;
}) {
  const [open, setOpen] = useState(true);
  const totalMs = module.questionIds.reduce(
    (sum, questionId) => sum + (questions.get(questionId)?.timeSpentMs ?? 0),
    0
  );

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
        <span className="min-w-0 flex-1 truncate text-[17px] font-semibold text-slate-800">
          {module.title}
        </span>
        <span className="shrink-0 text-sm text-slate-400">{secondsText(totalMs)}</span>
      </button>
      {open &&
        module.questionIds.map((questionId, index) => {
          const question = questions.get(questionId);
          const selected = questionId === selectedQuestionId;
          const changeTimes = Math.max(0, (question?.changeCount ?? 0) - 1);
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
                ({String(index + 1).padStart(2, '0')})
              </span>
              <span className="w-14 shrink-0 text-sm tabular-nums text-slate-500">
                {secondsText(question?.timeSpentMs ?? null)}
              </span>
              {question?.isCorrect ? (
                <CheckCircleFilled className="text-lg review-result-icon--correct" />
              ) : (
                <CloseCircleFilled className="text-lg review-result-icon--wrong" />
              )}
              {changeTimes > 0 ? (
                <span className="shrink-0 whitespace-nowrap rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-700">
                  修改{changeTimes}次
                </span>
              ) : null}
            </button>
          );
        })}
    </div>
  );
}

function ChoiceRow({
  choiceKey,
  html,
  correct,
  mine,
  percent,
  count,
  reveal,
}: {
  choiceKey: string;
  html: string;
  correct: boolean;
  mine: boolean;
  percent: number;
  count: number;
  reveal: boolean;
}) {
  if (!reveal) {
    return (
      <div
        className={`flex items-start gap-3 rounded-lg border px-3.5 py-2.5 ${
          mine ? 'border-blue-400 bg-blue-50' : 'border-slate-200 bg-white'
        }`}
      >
        <span
          className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-sm font-semibold ${
            mine ? 'border-blue-500 bg-blue-500 text-white' : 'border-slate-300 bg-white text-slate-600'
          }`}
        >
          {choiceKey}
        </span>
        <div
          data-highlight-scope={`choice-${choiceKey}`}
          className="min-w-0 flex-1 text-[16px] leading-7 [&_.rich-content]:text-[16px] [&_.rich-content]:leading-7"
        >
          <HtmlPreview html={html} />
        </div>
      </div>
    );
  }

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
        data-highlight-scope={`choice-${choiceKey}`}
        className="min-w-0 flex-1 text-[16px] leading-7 [&_.rich-content]:text-[16px] [&_.rich-content]:leading-7"
      >
        <HtmlPreview html={html} />
      </div>
      <span className="shrink-0 text-sm text-slate-500">
        {percent}%（{count}）
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1">
        {correct && (
          <Tag color="green" className="m-0">
            正确答案
          </Tag>
        )}
        {mine && (
          <Tag color={correct ? 'green' : 'red'} className="m-0">
            你的选择
          </Tag>
        )}
      </span>
    </div>
  );
}

export type AttemptReviewViewProps = {
  review: AttemptReview;
  showAnswer: boolean;
  onShowAnswerChange: (value: boolean) => void;
  answerSwitchDisabled: boolean;
  selectedQuestionId: string | null;
  onSelectQuestion: (questionId: string) => void;
  identity: ReactNode;
  leading?: ReactNode;
  footerText?: string;
  showQuestionAnalysis?: boolean;
};

export function AttemptReviewView({
  review,
  showAnswer,
  onShowAnswerChange,
  answerSwitchDisabled,
  selectedQuestionId,
  onSelectQuestion,
  identity,
  leading,
  footerText,
  showQuestionAnalysis = false,
}: AttemptReviewViewProps) {
  const questionById = new Map(review.questions.map((question) => [question.questionId, question]));
  const question =
    selectedQuestionId === null ? null : (questionById.get(selectedQuestionId) ?? null);
  const choiceStats = new Map((question?.choiceStats ?? []).map((item) => [item.key, item]));
  const reveal = showAnswer;
  const highlightTool = useHighlightTool({
    attemptId: review.attemptId,
    questionKey: question?.questionId ?? null,
  });
  const [analysisOpen, setAnalysisOpen] = useState(false);
  const [flashRed, setFlashRed] = useState(false);
  const [panelPosition, setPanelPosition] = useState<{ left: number; top: number } | null>(null);
  const flashTimerRef = useRef<number | null>(null);
  const analysisPanelRef = useRef<HTMLDivElement | null>(null);
  const panelDragRef = useRef<{ offsetX: number; offsetY: number } | null>(null);

  useEffect(() => {
    setAnalysisOpen(false);
    setFlashRed(false);
    setPanelPosition(null);
    panelDragRef.current = null;
    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = null;
    }
  }, [question?.questionId]);

  useEffect(
    () => () => {
      if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
    },
    []
  );

  const handleAnalysisClick = () => {
    if (!question || question.isCorrect) return;
    if (!question.analysisHtml) {
      setFlashRed(false);
      if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
      window.requestAnimationFrame(() => setFlashRed(true));
      flashTimerRef.current = window.setTimeout(() => {
        setFlashRed(false);
        flashTimerRef.current = null;
      }, 650);
      message.warning('尚未完成错题分析');
      return;
    }
    setAnalysisOpen((open) => !open);
  };

  const handlePanelDragStart = (event: ReactPointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest('button')) return;
    const panel = analysisPanelRef.current;
    if (!panel) return;
    const rect = panel.getBoundingClientRect();
    panelDragRef.current = {
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
    };
    setPanelPosition({ left: rect.left, top: rect.top });
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  };

  const handlePanelDragMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = panelDragRef.current;
    const panel = analysisPanelRef.current;
    if (!drag || !panel) return;
    const rect = panel.getBoundingClientRect();
    const maxLeft = Math.max(0, window.innerWidth - rect.width);
    const maxTop = Math.max(0, window.innerHeight - rect.height);
    const left = Math.min(Math.max(0, event.clientX - drag.offsetX), maxLeft);
    const top = Math.min(Math.max(0, event.clientY - drag.offsetY), maxTop);
    setPanelPosition({ left, top });
  };

  const handlePanelDragEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!panelDragRef.current) return;
    panelDragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  return (
    <div className="flex h-screen flex-col bg-slate-50 [&_.ant-tag]:text-[13px] [&_.ant-tag]:leading-6">
      <header className="flex items-center gap-4 border-b border-slate-200 bg-white px-6 py-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <div className="truncate text-2xl font-semibold text-slate-900">{review.examTitle}</div>
            {review.examCode ? (
              <ExamCodeTag code={review.examCode} className="m-0 shrink-0" />
            ) : null}
          </div>
          <div className="mt-1.5 text-sm text-slate-500">
            开考 {formatDateTime(review.startedAt)} · 交卷{' '}
            {review.submittedAt ? formatDateTime(review.submittedAt) : '未交卷'} · 用时{' '}
            {formatDurationMs(review.totalUsedMs)}
          </div>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-4 text-base text-slate-700">
          {identity}
          <Tag className="m-0">{ATTEMPT_STATUS_LABELS[review.status] ?? review.status}</Tag>
          <span className="flex items-center gap-2">
            <Switch
              checked={showAnswer}
              disabled={answerSwitchDisabled}
              onChange={onShowAnswerChange}
            />
            展示答案
          </span>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {leading}
        <aside className="w-60 shrink-0 overflow-y-auto border-r border-slate-200 bg-white p-2.5">
          {review.modules.map((module) => (
            <ModuleGroup
              key={module.moduleId}
              module={module}
              questions={questionById}
              selectedQuestionId={selectedQuestionId}
              onSelect={onSelectQuestion}
            />
          ))}
        </aside>

        <main className="flex min-w-0 flex-1 flex-col overflow-hidden p-5">
          {question === null ? (
            <div className="flex h-full items-center justify-center text-lg text-slate-500">
              没有题目
            </div>
          ) : (
            <div
              ref={highlightTool.contentRootRef}
              onClickCapture={highlightTool.contentClickCapture}
              className="flex min-h-0 flex-1 flex-col rounded-xl border border-slate-200 bg-white p-5"
            >
              <div className="flex shrink-0 flex-wrap items-center gap-3">
                <span className="text-xl font-semibold text-slate-900">
                  题目 {question.orderIndex}
                </span>
                <span className="text-sm text-slate-500">{question.moduleTitle}</span>
                {question.questionType ? (
                  <Tag color="blue" className="m-0">
                    {question.questionType}
                  </Tag>
                ) : null}
                {question.knowledgePoint ? <Tag className="m-0">{question.knowledgePoint}</Tag> : null}
                {!question.questionType && !question.knowledgePoint ? (
                  <Tag className="m-0">未分类</Tag>
                ) : null}
                <Tag className="m-0">{difficultyLabel(question.difficulty)}</Tag>
                <div className="ml-auto flex flex-wrap items-center gap-3">
                  <HighlightToggleButton
                    active={highlightTool.highlighterOn}
                    onClick={highlightTool.toggleHighlighter}
                  />
                  <span
                    className={`text-lg font-semibold ${
                      question.isCorrect ? 'text-emerald-600' : 'text-red-500'
                    }`}
                  >
                    {question.isCorrect ? '回答正确' : '回答错误'}
                  </span>
                </div>
                <span className="text-sm text-slate-500">
                  本题用时 {secondsText(question.timeSpentMs)}
                </span>
              </div>

              <div className="mt-4 flex min-h-0 flex-1 gap-4">
                <div className="w-1/2 min-w-0 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-4">
                  <div className="mb-2.5 flex items-center gap-2 text-sm font-semibold text-slate-600">
                    <span className="h-4 w-1 rounded bg-blue-500" />
                    阅读材料
                  </div>
                  {question.passageHtml ? (
                    <ReviewText
                      html={question.passageHtml}
                      scope="passage"
                      className="whitespace-pre-line font-serif text-[17px] leading-8 text-slate-900 [&_.rich-content]:text-[17px] [&_.rich-content]:leading-8"
                    />
                  ) : (
                    <div className="text-base text-slate-500">本题没有阅读材料</div>
                  )}
                </div>

                <div className="w-1/2 min-w-0 space-y-4 overflow-y-auto pr-1">
                  <div className="rounded-lg border border-slate-200 p-4">
                    <div className="mb-2 text-sm font-semibold text-slate-600">题干</div>
                    <ReviewText
                      html={question.stemHtml}
                      scope="stem"
                      className="text-[16px] leading-7 text-slate-800 [&_.rich-content]:text-[16px] [&_.rich-content]:leading-7"
                    />
                  </div>

                  <div className="space-y-2.5">
                    {question.choices.map((choice) => (
                      <ChoiceRow
                        key={choice.key}
                        choiceKey={choice.key}
                        html={choice.html}
                        correct={choice.key === question.correctChoiceKey}
                        mine={choice.key === question.myChoiceKey}
                        percent={choiceStats.get(choice.key)?.percent ?? 0}
                        count={choiceStats.get(choice.key)?.count ?? 0}
                        reveal={reveal}
                      />
                    ))}
                  </div>

                  {reveal ? (
                    <div className="rounded-lg border border-slate-200 p-4">
                      <div className="mb-2 text-sm font-semibold text-slate-600">解析</div>
                      {question.explanationHtml ? (
                        <ReviewText
                          html={question.explanationHtml}
                          scope="explanation"
                          className="text-[16px] leading-7 text-slate-800 [&_.rich-content]:text-[16px] [&_.rich-content]:leading-7"
                        />
                      ) : (
                        <div className="text-base text-slate-500">本题没有解析</div>
                      )}
                    </div>
                  ) : null}

                  {reveal ? (
                    <div className="rounded-lg border border-slate-200 p-4">
                      <div className="text-base font-semibold text-slate-800">作答轨迹</div>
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
                  ) : null}

                  <div className="space-y-4 rounded-lg border border-slate-200 p-4">
                    <div className="space-y-1.5 text-base text-slate-700">
                      <div>
                        <span className="text-slate-500">题型与知识点：</span>
                        {[question.questionType, question.knowledgePoint]
                          .filter((item): item is string => Boolean(item))
                          .join(' · ') || '未分类'}
                      </div>
                      <div className="break-all">
                        <span className="text-slate-500">来源：</span>
                        {question.sourceNote ?? '—'}
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <Metric label="正确率" value={formatPercent(question.stats.accuracy)} />
                      <Metric
                        label="中位用时"
                        value={formatDurationMs(question.stats.medianTimeMs)}
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {footerText ? (
        <div className="border-t border-slate-200 bg-white px-6 py-2.5 text-sm text-amber-700">
          {footerText}
        </div>
      ) : null}

      {showQuestionAnalysis && question ? (
        <>
          {question.isCorrect ? (
            <button
              type="button"
              disabled
              aria-label="本题回答正确"
              className="fixed right-6 bottom-6 z-40 flex h-14 w-14 cursor-default items-center justify-center rounded-2xl border border-emerald-300 bg-emerald-500 text-white shadow-[0_12px_28px_rgb(16_185_129/0.32)]"
            >
              <CheckOutlined className="text-xl" />
            </button>
          ) : (
            <button
              type="button"
              aria-expanded={analysisOpen}
              onClick={handleAnalysisClick}
              className={`fixed right-6 bottom-6 z-40 flex h-14 items-center gap-2 rounded-2xl border px-5 text-base font-semibold shadow-xl transition ${
                flashRed
                  ? 'review-analysis-btn--flash'
                  : 'border-blue-200 bg-gradient-to-br from-blue-600 to-blue-400 text-white hover:brightness-105'
              } ${analysisOpen ? 'ring-4 ring-blue-200' : ''}`}
            >
              <FileTextOutlined />
              错题分析
            </button>
          )}

          {analysisOpen && question.analysisHtml ? (
            <div
              ref={analysisPanelRef}
              style={panelPosition ? { left: panelPosition.left, top: panelPosition.top } : undefined}
              className={`fixed z-50 flex max-h-[60vh] w-[630px] max-w-[calc(100vw-3rem)] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl ${
                panelPosition ? '' : 'right-6 bottom-24'
              }`}
            >
              <div
                onPointerDown={handlePanelDragStart}
                onPointerMove={handlePanelDragMove}
                onPointerUp={handlePanelDragEnd}
                onPointerCancel={handlePanelDragEnd}
                className="review-analysis-panel-header flex shrink-0 cursor-move touch-none select-none items-center justify-between border-b border-white/20 px-5 py-3.5"
              >
                <span className="text-base font-semibold">错题分析</span>
                <button
                  type="button"
                  onClick={() => setAnalysisOpen(false)}
                  aria-label="关闭错题分析"
                  className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-white/85 transition hover:bg-white/20 hover:text-white"
                >
                  <CloseOutlined />
                </button>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
                <HtmlPreview
                  html={question.analysisHtml}
                  className="text-[18px] leading-8 [&_.rich-content]:text-[18px] [&_.rich-content]:leading-8"
                />
              </div>
            </div>
          ) : null}
        </>
      ) : null}

      <HighlightPaletteOverlay
        activeHighlight={highlightTool.activeHighlight}
        palettePos={highlightTool.palettePos}
        paletteRef={highlightTool.paletteRef}
        onColorChange={highlightTool.onColorChange}
        onToggleUnderline={highlightTool.onToggleUnderline}
        onDelete={highlightTool.onDelete}
      />

      <ReviewDictionaryPopup
        contentRootRef={highlightTool.contentRootRef}
        questionKey={question?.questionId ?? null}
        attemptId={review.attemptId}
        examTitle={review.examTitle}
        moduleTitle={question?.moduleTitle ?? null}
      />
    </div>
  );
}
