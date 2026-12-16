import type { QuestionRecord } from '@satmock/contracts';
import { Spin, Tag } from 'antd';
import { useEffect, useState } from 'react';
import { api } from '../lib/apiClient';
import { reportApiError } from '../lib/report-error';
import { HtmlPreview } from './HtmlPreview';

// 列表行下方展开的题目详情：阅读材料、题干与四个选项
export function QuestionInlineDetail({ questionId }: { questionId: string }) {
  const [record, setRecord] = useState<QuestionRecord | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setRecord(null);
    api
      .getQuestion(questionId)
      .then((result) => {
        if (!cancelled) setRecord(result);
      })
      .catch((error: unknown) => {
        if (!cancelled) reportApiError(error, '加载题目详情失败');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [questionId]);

  if (loading) {
    return (
      <div className="flex justify-center py-4">
        <Spin size="small" />
      </div>
    );
  }
  if (!record) {
    return <div className="text-xs text-slate-400">题目详情加载失败</div>;
  }

  return (
    <div className="space-y-3 text-sm">
      {record.passageHtml ? (
        <div className="rounded-md border border-slate-200 bg-white p-3">
          <div className="mb-1 text-xs font-semibold text-slate-500">阅读材料</div>
          <HtmlPreview html={record.passageHtml} className="whitespace-pre-line" />
        </div>
      ) : null}
      <div>
        <div className="mb-1 text-xs font-semibold text-slate-500">题干</div>
        <HtmlPreview html={record.stemHtml} />
      </div>
      <div>
        <div className="mb-1 text-xs font-semibold text-slate-500">选项</div>
        <div className="space-y-1.5">
          {record.choices.map((choice) => (
            <div key={choice.key} className="flex items-start gap-2">
              <Tag className="m-0 shrink-0">{choice.key}</Tag>
              <div className="min-w-0 flex-1">
                <HtmlPreview html={choice.html} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
