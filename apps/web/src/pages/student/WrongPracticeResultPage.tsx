import type { WrongPracticeResult } from '@satmock/contracts';
import { Button, message } from 'antd';
import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { WrongPracticeReviewView } from '../../components/WrongPracticeReviewView';
import { ApiError, api } from '../../lib/apiClient';
import { reportApiError } from '../../lib/report-error';

export function WrongPracticeResultPage() {
  const { id = '' } = useParams<{ id: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const stateResult = (location.state as { result?: WrongPracticeResult } | null)?.result;
  const [result, setResult] = useState<WrongPracticeResult | null>(
    stateResult && stateResult.practiceId === id ? stateResult : null
  );
  const [loading, setLoading] = useState(result === null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    if (result !== null || !id) return;
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    api
      .getWrongPracticeResult(id)
      .then((loaded) => {
        if (!cancelled) setResult(loaded);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        if (error instanceof ApiError) setLoadError(error.message);
        else {
          reportApiError(error, '加载错题练习结果失败');
          setLoadError('无法加载错题练习结果');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id, result]);

  const retryPractice = async () => {
    if (result === null || retrying) return;
    setRetrying(true);
    try {
      const session = await api.startWrongPractice(result.sourceAttemptId);
      navigate(`/student/wrong-practices/${session.id}`);
    } catch (error) {
      if (error instanceof ApiError) message.error(error.message);
      else reportApiError(error, '进入错题重做失败');
      setRetrying(false);
    }
  };

  if (loading && result === null) {
    return (
      <div className="flex h-screen items-center justify-center text-slate-500">
        加载错题练习结果
      </div>
    );
  }

  if (result === null) {
    return (
      <div className="flex h-screen flex-col bg-slate-50">
        <div className="flex flex-1 items-center justify-center p-6">
          <div className="w-full max-w-lg space-y-4">
            <div className="rounded-lg border border-slate-200 bg-white px-5 py-4">
              <div className="text-lg font-semibold text-slate-900">错题练习结果</div>
              <div className="mt-3 text-[15px] text-slate-600">
                {loadError ?? '无法加载错题练习结果'}
              </div>
              <div className="mt-4">
                <Button onClick={() => navigate('/student')}>返回首页</Button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <WrongPracticeReviewView
      result={result}
      retrying={retrying}
      onRetry={() => void retryPractice()}
    />
  );
}
