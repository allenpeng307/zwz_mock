import { CloseOutlined } from '@ant-design/icons';
import type { AttemptRecord } from '../lib/offline/attempt-record';
import { BookmarkIcon } from './BookmarkIcon';

type BluebookNavigatorProps = {
  moduleTitle: string;
  questionIds: string[];
  answers: AttemptRecord['answers'];
  questionIndex: number;
  allowReview: boolean;
  onJump: (index: number) => void;
  onClose: () => void;
};

export function BluebookNavigator({
  moduleTitle,
  questionIds,
  answers,
  questionIndex,
  allowReview,
  onJump,
  onClose,
}: BluebookNavigatorProps) {
  const answeredCount = questionIds.filter((itemId) => answers[itemId]?.choiceKey).length;
  const flaggedCount = questionIds.filter((itemId) => answers[itemId]?.flagged).length;

  return (
    <div
      role="dialog"
      aria-label="题号导航"
      className="overflow-hidden rounded-xl border border-slate-300 bg-white shadow-2xl"
    >
      <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-5 py-3.5">
        <div className="min-w-0">
          <div className="truncate text-base font-semibold text-slate-900">{moduleTitle}</div>
          <div className="text-sm text-slate-500">Question Navigator</div>
        </div>
        <button
          type="button"
          aria-label="关闭题号导航"
          onClick={onClose}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
        >
          <CloseOutlined />
        </button>
      </div>

      <div className="max-h-[55vh] overflow-y-auto px-5 py-4">
        <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-dashed border-slate-200 pb-3 text-sm text-slate-600">
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-3.5 w-3.5 rounded-sm border border-slate-900 ring-2 ring-blue-600 ring-offset-2" />
            当前题
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-3.5 w-3.5 rounded-sm border border-slate-900 bg-slate-900" />
            已答
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-3.5 w-3.5 rounded-sm border border-slate-400 bg-white" />
            未答
          </span>
          <span className="flex items-center gap-1.5">
            <BookmarkIcon filled className="text-base text-red-600" />
            标记待回看
          </span>
        </div>

        <div className="grid grid-cols-7 gap-2 sm:grid-cols-10">
          {questionIds.map((itemId, index) => {
            const answered = Boolean(answers[itemId]?.choiceKey);
            const flagged = Boolean(answers[itemId]?.flagged);
            const isCurrent = index === questionIndex;
            const locked = !allowReview && index < questionIndex;
            return (
              <button
                key={itemId}
                type="button"
                disabled={locked}
                aria-label={`第 ${index + 1} 题${answered ? '，已作答' : '，未作答'}${flagged ? '，标记待回看' : ''}${isCurrent ? '，当前题目' : ''}`}
                aria-current={isCurrent ? 'step' : undefined}
                onClick={() => onJump(index)}
                className={`relative flex h-11 items-center justify-center rounded-lg border text-base font-semibold transition ${
                  answered
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-400 bg-white text-slate-800'
                } ${isCurrent ? 'ring-2 ring-blue-600 ring-offset-2' : ''} ${
                  locked
                    ? 'cursor-not-allowed opacity-35'
                    : answered
                      ? 'hover:bg-slate-800'
                      : 'hover:border-slate-900'
                }`}
              >
                {index + 1}
                {flagged ? (
                  <BookmarkIcon
                    filled
                    className="absolute -right-1.5 -top-1.5 text-base text-red-600 drop-shadow-sm"
                  />
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3 text-sm text-slate-600">
        <span>
          已答 {answeredCount} / {questionIds.length}
        </span>
        <span>标记待回看 {flaggedCount}</span>
      </div>
    </div>
  );
}
