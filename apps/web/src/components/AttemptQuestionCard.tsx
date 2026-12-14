import { MinusCircleOutlined, UndoOutlined } from '@ant-design/icons';
import type { ChoiceKey, QuestionForStudent } from '@satmock/contracts';
import { HtmlPreview } from './HtmlPreview';

type AttemptQuestionCardProps = {
  question: QuestionForStudent;
  selected: ChoiceKey | null;
  onSelect: (choiceKey: ChoiceKey) => void;
  // 排除选项只影响本机显示，不写入答卷也不产生事件
  eliminated?: ChoiceKey[];
  onToggleEliminate?: (choiceKey: ChoiceKey) => void;
  showPassage?: boolean;
  disabled?: boolean;
};

export function AttemptQuestionCard({
  question,
  selected,
  onSelect,
  eliminated = [],
  onToggleEliminate,
  showPassage = true,
  disabled = false,
}: AttemptQuestionCardProps) {
  const withPassage = showPassage && question.passageHtml !== null;
  return (
    <div className={withPassage ? 'grid grid-cols-2 gap-8' : ''}>
      {withPassage ? (
        <div className="max-h-[62vh] overflow-y-auto pr-3 font-serif text-[17px] leading-8">
          <HtmlPreview html={question.passageHtml ?? ''} className="whitespace-pre-line" />
        </div>
      ) : null}
      <div>
        <HtmlPreview html={question.stemHtml} />
        <div className="mt-6 space-y-3">
          {question.choices.map((choice) => {
            const isSelected = selected === choice.key;
            const isEliminated = eliminated.includes(choice.key);
            return (
              <div key={choice.key} className="flex items-center gap-3">
                <button
                  type="button"
                  disabled={disabled || isEliminated}
                  onClick={() => onSelect(choice.key)}
                  className={`flex-1 rounded-md border px-5 py-4 text-left transition ${
                    isSelected
                      ? 'border-blue-600 bg-blue-50 text-blue-700 ring-1 ring-blue-600'
                      : isEliminated
                        ? 'cursor-not-allowed border-slate-200 bg-white text-slate-400'
                        : 'border-slate-300 bg-white text-slate-800 hover:border-slate-500'
                  } disabled:cursor-not-allowed`}
                >
                  <HtmlPreview
                    html={choice.html}
                    inheritColor
                    className={isEliminated ? 'eliminated' : undefined}
                  />
                </button>
                {onToggleEliminate ? (
                  <button
                    type="button"
                    aria-label={isEliminated ? `恢复选项 ${choice.key}` : `排除选项 ${choice.key}`}
                    title={isEliminated ? '恢复选项' : '排除选项'}
                    onClick={() => onToggleEliminate(choice.key)}
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-base transition ${
                      isEliminated
                        ? 'border-blue-600 text-blue-700 hover:border-blue-700'
                        : 'border-slate-400 text-slate-500 hover:border-slate-600'
                    }`}
                  >
                    {isEliminated ? <UndoOutlined /> : <MinusCircleOutlined />}
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
