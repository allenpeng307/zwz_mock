import type { AttemptListItem, AttemptReview } from '@satmock/contracts';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AttemptReviewView } from '../../components/AttemptReviewView';
import { api } from '../../lib/apiClient';
import { ATTEMPT_STATUS_LABELS } from '../../lib/labels';
import { reportApiError } from '../../lib/report-error';

export function AttemptReviewPage() {
  const { attemptId = '' } = useParams<{ attemptId: string }>();
  const navigate = useNavigate();
  const [review, setReview] = useState<AttemptReview | null>(null);
  const [attempts, setAttempts] = useState<AttemptListItem[]>([]);
  const [selectedQuestionId, setSelectedQuestionId] = useState<string | null>(null);
  const [showAnswer, setShowAnswer] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!attemptId) return;
    let cancelled = false;
    setLoading(true);
    api
      .getAttemptReview(attemptId)
      .then(async (value) => {
        if (cancelled) return;
        setReview(value);
        setSelectedQuestionId((current) => current ?? value.questions[0]?.questionId ?? null);
        const attemptList = await api.listExamAttempts(value.examId);
        if (cancelled) return;
        setAttempts(attemptList.items);
      })
      .catch((error: unknown) => reportApiError(error, '加载答卷失败'))
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [attemptId]);

  if (loading && review === null) {
    return <div className="flex h-screen items-center justify-center text-slate-500">加载答卷</div>;
  }

  if (review === null) {
    return <div className="flex h-screen items-center justify-center text-slate-500">答卷不存在</div>;
  }

  return (
    <AttemptReviewView
      key={review.attemptId}
      review={review}
      showAnswer={showAnswer}
      onShowAnswerChange={setShowAnswer}
      answerSwitchDisabled={false}
      selectedQuestionId={selectedQuestionId}
      onSelectQuestion={setSelectedQuestionId}
      identity={
        <span>
          {review.displayName}（{review.username}）
        </span>
      }
      showQuestionAnalysis
      leading={
        <aside className="w-40 shrink-0 overflow-y-auto border-r border-slate-200 bg-white p-2.5">
          <div className="px-2 py-1 text-sm font-semibold text-slate-400">
            学生（{attempts.length}）
          </div>
          {attempts.map((item) => {
            const active = item.attemptId === review.attemptId;
            return (
              <button
                key={item.studentId}
                type="button"
                disabled={item.attemptId === null}
                onClick={() => {
                  if (item.attemptId === null || active) return;
                  navigate(`/admin/attempts/${item.attemptId}/review`, { replace: true });
                }}
                className={`mt-1 flex w-full flex-col rounded-md px-2.5 py-2 text-left transition ${
                  active
                    ? 'bg-blue-50 text-blue-700'
                    : item.attemptId === null
                      ? 'cursor-not-allowed text-slate-400'
                      : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span className="truncate text-base font-medium">{item.displayName}</span>
                <span className="truncate text-sm text-slate-500">
                  {ATTEMPT_STATUS_LABELS[item.status] ?? item.status}
                  {item.rawScore === null ? '' : ` · ${item.rawScore}/${item.maxScore ?? '—'}`}
                </span>
              </button>
            );
          })}
        </aside>
      }
    />
  );
}
