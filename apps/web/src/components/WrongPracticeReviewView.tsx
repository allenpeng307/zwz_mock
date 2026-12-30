import { CheckCircleFilled, CloseCircleFilled } from '@ant-design/icons';
import type { WrongPracticeResult, WrongPracticeResultQuestion } from '@satmock/contracts';
import { Button, Switch, Tag } from 'antd';
import { useState } from 'react';
import {
  HighlightPaletteOverlay,
} from './HighlightControls';
import { HtmlPreview } from './HtmlPreview';
import { ReviewDictionaryPopup } from './ReviewDictionaryPopup';
import { useHighlightTool } from '../lib/use-highlight-tool';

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

function PracticeChoiceRow({
  choiceKey,
  html,
  correct,
  mine,
  reveal,
}: {
  choiceKey: string;
  html: string;
  correct: boolean;
  mine: boolean;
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

export function WrongPracticeReviewView({
  result,
  retrying,
  onRetry,
}: {
  result: WrongPracticeResult;
  retrying: boolean;
  onRetry: () => void;
}) {
  const [selectedQuestionId, setSelectedQuestionId] = useState<string | null>(
    result.questions[0]?.questionId ?? null
  );
  const [showAnswer, setShowAnswer] = useState(false);
  const question =
    result.questions.find((item) => item.questionId === selectedQuestionId) ?? null;
  const highlightTool = useHighlightTool({
    attemptId: result.practiceId,
    questionKey: question?.questionId ?? null,
  });

  return (
    <div className="flex h-screen flex-col bg-slate-50 [&_.ant-tag]:text-[13px] [&_.ant-tag]:leading-6">
      <header className="grid shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-4 border-b border-slate-200 bg-white px-6 py-4">
        <div className="min-w-0">
          <div className="truncate text-2xl font-semibold text-slate-900">错题练习结果</div>
          <div className="mt-1.5 truncate text-sm text-slate-500">{result.examTitle}</div>
        </div>
        <div className="flex shrink-0 justify-center">
          <Button type="primary" loading={retrying} onClick={onRetry}>
            再次重做
          </Button>
        </div>
        <div className="flex shrink-0 items-center justify-end gap-4 text-base text-slate-700">
          <span className="whitespace-nowrap">
            正确题数{' '}
            <span className="font-semibold text-slate-900">
              {result.correctCount} / {result.questionCount}
            </span>
          </span>
          <span className="flex items-center gap-2">
            <Switch checked={showAnswer} onChange={setShowAnswer} />
            展示答案
          </span>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside className="w-60 shrink-0 overflow-y-auto border-r border-slate-200 bg-white p-2.5">
          <div className="mb-1.5">
            <div className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2.5 text-left">
              <span className="min-w-0 flex-1 truncate text-[17px] font-semibold text-slate-800">
                错题练习
              </span>
              <span className="shrink-0 text-sm text-slate-400">{result.questionCount} 题</span>
            </div>
            {result.questions.map((item) => {
              const selected = item.questionId === selectedQuestionId;
              return (
                <button
                  key={item.questionId}
                  type="button"
                  onClick={() => setSelectedQuestionId(item.questionId)}
                  className={`flex w-full items-center gap-1.5 rounded-md py-2 pl-5 pr-2 text-left ${
                    selected ? 'bg-blue-100 text-blue-800' : 'hover:bg-slate-50'
                  }`}
                >
                  <span className="shrink-0 text-sm tabular-nums text-slate-500">
                    ({String(item.orderIndex).padStart(2, '0')})
                  </span>
                  {item.questionNo ? (
                    <span className="shrink-0 text-sm tabular-nums text-slate-500">
                      {item.questionNo}
                    </span>
                  ) : null}
                  {item.isCorrect ? (
                    <CheckCircleFilled className="text-lg review-result-icon--correct" />
                  ) : (
                    <CloseCircleFilled className="text-lg review-result-icon--wrong" />
                  )}
                </button>
              );
            })}
          </div>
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
                {question.questionNo ? (
                  <Tag color="geekblue" className="m-0">
                    {question.questionNo}
                  </Tag>
                ) : null}
                <Tag className="m-0">错题练习</Tag>
                <span
                  className={`ml-auto text-lg font-semibold ${
                    question.isCorrect ? 'text-emerald-600' : 'text-red-500'
                  }`}
                >
                  {question.isCorrect ? '回答正确' : '回答错误'}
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
                      <PracticeChoiceRow
                        key={choice.key}
                        choiceKey={choice.key}
                        html={choice.html}
                        correct={choice.key === question.correctChoiceKey}
                        mine={choice.key === question.myChoiceKey}
                        reveal={showAnswer}
                      />
                    ))}
                  </div>

                  {showAnswer ? (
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
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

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
        attemptId={result.sourceAttemptId}
        examTitle={result.examTitle}
        moduleTitle="错题练习"
      />
    </div>
  );
}
