import { CheckCircleFilled, CloseCircleFilled, CopyOutlined, DownOutlined } from '@ant-design/icons';
import type { AttemptReview, AttemptReviewModule, AttemptReviewQuestion } from '@satmock/contracts';
import { message, Switch, Tag, Tooltip } from 'antd';
import type { ReactNode } from 'react';
import { useState } from 'react';
import {
  HighlightPaletteOverlay,
  HighlightToggleButton,
} from './HighlightControls';
import { HtmlPreview } from './HtmlPreview';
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
                <CheckCircleFilled className="text-lg text-emerald-500" />
              ) : (
                <CloseCircleFilled className="text-lg text-red-500" />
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

  const copyCode = async (code: string) => {
    await navigator.clipboard.writeText(code);
    message.success('已复制试卷代号');
  };

  return (
    <div className="flex h-screen flex-col bg-slate-50 [&_.ant-tag]:text-[13px] [&_.ant-tag]:leading-6">
      <header className="flex items-center gap-4 border-b border-slate-200 bg-white px-6 py-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <div className="truncate text-2xl font-semibold text-slate-900">{review.examTitle}</div>
            {review.examCode ? (
              <Tooltip title="点击复制试卷代号">
                <Tag
                  color="purple"
                  className="m-0 shrink-0 cursor-pointer"
                  onClick={() => void copyCode(review.examCode as string)}
                >
                  {review.examCode}
                  <CopyOutlined className="ml-1" />
                </Tag>
              </Tooltip>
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
                    <div className="grid grid-cols-3 gap-3">
                      <Metric label="正确率" value={formatPercent(question.stats.accuracy)} />
                      <Metric
                        label="中位用时"
                        value={formatDurationMs(question.stats.medianTimeMs)}
                      />
                      <Metric
                        label="区分度"
                        value={
                          question.stats.discrimination === null
                            ? '—'
                            : String(question.stats.discrimination)
                        }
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

      <HighlightPaletteOverlay
        activeHighlight={highlightTool.activeHighlight}
        palettePos={highlightTool.palettePos}
        paletteRef={highlightTool.paletteRef}
        onColorChange={highlightTool.onColorChange}
        onToggleUnderline={highlightTool.onToggleUnderline}
        onDelete={highlightTool.onDelete}
      />
    </div>
  );
}
