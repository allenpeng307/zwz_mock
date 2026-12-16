import { MinusCircleOutlined, UndoOutlined } from '@ant-design/icons';
import type { ChoiceKey, QuestionForStudent } from '@satmock/contracts';
import { HtmlPreview } from './HtmlPreview';

type BluebookQuestionCardProps = {
  question: QuestionForStudent;
  selected: ChoiceKey | null;
  onSelect: (choiceKey: ChoiceKey) => void;
  eliminated: ChoiceKey[];
  onToggleEliminate: (choiceKey: ChoiceKey) => void;
  disabled?: boolean;
};

export function BluebookQuestionCard({
  question,
  selected,
  onSelect,
  eliminated,
  onToggleEliminate,
  disabled = false,
}: BluebookQuestionCardProps) {
  return (
    <div>
      <div
        data-highlight-scope="stem"
        className="text-[18px] leading-8 text-slate-900 [&_.rich-content]:text-[18px] [&_.rich-content]:leading-8"
      >
        <HtmlPreview html={question.stemHtml} />
      </div>
      <div className="mt-6 space-y-2.5">
        {question.choices.map((choice) => {
          const isSelected = selected === choice.key;
          const isEliminated = eliminated.includes(choice.key);
          return (
            <div key={choice.key} className="flex items-stretch gap-2">
              <button
                type="button"
                disabled={disabled || isEliminated}
                aria-pressed={isSelected}
                aria-label={`选择选项 ${choice.key}${isEliminated ? '（已排除）' : ''}`}
                onClick={() => onSelect(choice.key)}
                className={`flex min-w-0 flex-1 items-start gap-3 rounded-lg border-2 px-4 py-3.5 text-left transition ${
                  isSelected
                    ? 'border-blue-700 bg-blue-50 text-blue-900'
                    : isEliminated
                      ? 'cursor-not-allowed border-slate-200 bg-slate-50 text-slate-400'
                      : 'border-slate-300 bg-white text-slate-900 hover:border-slate-600'
                } disabled:cursor-not-allowed`}
              >
                <span
                  className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 text-sm font-bold ${
                    isSelected
                      ? 'border-blue-700 bg-blue-700 text-white'
                      : isEliminated
                        ? 'border-slate-300 text-slate-400'
                        : 'border-slate-500 text-slate-700'
                  }`}
                >
                  {choice.key}
                </span>
                <div
                  data-highlight-scope={`choice-${choice.key}`}
                  className="min-w-0 flex-1 text-[16px] leading-7 [&_.rich-content]:text-[16px] [&_.rich-content]:leading-7"
                >
                  <HtmlPreview
                    html={choice.html}
                    inheritColor
                    className={isEliminated ? 'eliminated text-slate-400' : ''}
                  />
                </div>
              </button>
              <button
                type="button"
                aria-label={isEliminated ? `恢复选项 ${choice.key}` : `排除选项 ${choice.key}`}
                aria-pressed={isEliminated}
                title={isEliminated ? `恢复选项 ${choice.key}` : `排除选项 ${choice.key}`}
                onClick={() => onToggleEliminate(choice.key)}
                className={`flex w-10 shrink-0 items-center justify-center rounded-lg border text-base transition ${
                  isEliminated
                    ? 'border-blue-700 bg-blue-50 text-blue-700 hover:border-blue-800'
                    : 'border-slate-300 bg-white text-slate-400 hover:border-slate-500 hover:text-slate-600'
                }`}
              >
                {isEliminated ? <UndoOutlined /> : <MinusCircleOutlined />}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
