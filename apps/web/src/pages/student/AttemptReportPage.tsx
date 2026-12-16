import type { AttemptReview } from '@satmock/contracts';
import { Alert } from 'antd';
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { AttemptReviewView } from '../../components/AttemptReviewView';
import { api } from '../../lib/apiClient';
import { reportApiError } from '../../lib/report-error';

function Notice({ title, message, footerText }: { title: string; message: string; footerText: string }) {
  return (
    <div className="flex h-screen flex-col bg-slate-50">
      <div className="flex flex-1 items-center justify-center p-6">
        <div className="w-full max-w-lg space-y-4">
          <div className="rounded-lg border border-slate-200 bg-white px-5 py-4">
            <div className="text-lg font-semibold text-slate-900">{title}</div>
            <div className="mt-3">
              <Alert type="info" showIcon message={message} />
            </div>
          </div>
        </div>
      </div>
      <div className="border-t border-slate-200 bg-white px-5 py-2 text-xs text-amber-700">
        {footerText}
      </div>
    </div>
  );
}

export function AttemptReportPage() {
  const { id = '' } = useParams<{ id: string }>();
  const [review, setReview] = useState<AttemptReview | null>(null);
  const [selectedQuestionId, setSelectedQuestionId] = useState<string | null>(null);
  const [showAnswer, setShowAnswer] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    setLoading(true);
    api
      .getStudentReview(id)
      .then((value) => {
        if (cancelled) return;
        setReview(value);
        setSelectedQuestionId((current) => current ?? value.questions[0]?.questionId ?? null);
      })
      .catch((error: unknown) => reportApiError(error, '加载报告失败'))
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (loading && review === null) {
    return <div className="flex h-screen items-center justify-center text-slate-500">加载报告</div>;
  }

  if (review === null) {
    return (
      <div className="flex h-screen items-center justify-center text-slate-500">无法加载报告</div>
    );
  }

  if (!review.published) {
    return <Notice title={review.examTitle} message="报告尚未发布" footerText={review.footerText} />;
  }

  if (!review.showResult) {
    return (
      <Notice
        title={review.examTitle}
        message="报告已发布，但本场不展示成绩"
        footerText={review.footerText}
      />
    );
  }

  return (
    <AttemptReviewView
      key={id}
      review={review}
      showAnswer={showAnswer}
      onShowAnswerChange={setShowAnswer}
      answerSwitchDisabled={!review.showCorrectAnswer}
      selectedQuestionId={selectedQuestionId}
      onSelectQuestion={setSelectedQuestionId}
      identity={null}
      footerText={review.footerText}
    />
  );
}
