import type {
  VocabularyEntry,
  VocabularyEntryListQuery,
  VocabularyEntryListResponse,
} from '@satmock/contracts';
import { Card, Empty, Pagination, Spin, Tag, Typography } from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/apiClient';
import { formatDateTime } from '../../lib/labels';
import { reportApiError } from '../../lib/report-error';

const DEFAULT_QUERY: VocabularyEntryListQuery = {
  page: 1,
  pageSize: 12,
};

function VocabularyCard({ entry }: { entry: VocabularyEntry }) {
  return (
    <div className="flex flex-col rounded-2xl border-2 border-sky-400/70 bg-white/60 p-4 shadow-[0_10px_24px_rgb(31_68_150/0.08)] backdrop-blur transition hover:shadow-[0_14px_30px_rgb(31_68_150/0.14)]">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-[26px] font-bold leading-tight text-slate-900">{entry.word}</span>
        {entry.phonetic ? (
          <span className="text-base text-slate-400">[{entry.phonetic}]</span>
        ) : null}
        {entry.prototype ? (
          <Tag color="blue" className="m-0">
            原型 {entry.prototype}
          </Tag>
        ) : null}
      </div>
      <div className="mt-3">
        <span className="inline-block rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-[15px] font-medium leading-6 text-blue-700">
          {entry.definition}
        </span>
      </div>
      <blockquote className="mt-3 flex-1 rounded-xl border-l-4 border-sky-300 bg-slate-50/80 px-3.5 py-3 font-serif text-[16px] leading-7 text-slate-700">
        {entry.sentence}
      </blockquote>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-400">
        {entry.sourceExamTitle ? <Tag className="m-0">{entry.sourceExamTitle}</Tag> : null}
        {entry.sourceModuleTitle ? <Tag className="m-0">{entry.sourceModuleTitle}</Tag> : null}
        <span className="ml-auto">{formatDateTime(entry.createdAt)}</span>
      </div>
    </div>
  );
}

export function VocabularyBookPage() {
  const [query, setQuery] = useState<VocabularyEntryListQuery>(DEFAULT_QUERY);
  const [data, setData] = useState<VocabularyEntryListResponse | null>(null);
  const [loading, setLoading] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setData(await api.listVocabularyEntries(query));
    } catch (error) {
      reportApiError(error, '加载单词本失败');
    } finally {
      setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // 复盘页在新窗口保存单词后，切回单词本时重新加载列表
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') void reload();
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [reload]);

  const items = data?.items ?? [];

  return (
    <div className="student-home-stack w-full">
      <Card
        className="glass student-panel"
        title={
          <div className="flex flex-wrap items-baseline gap-3">
            <span>单词本</span>
            <Typography.Text type="secondary" className="text-sm font-normal">
              共 {data?.total ?? 0} 个单词
            </Typography.Text>
          </div>
        }
      >
        <Spin spinning={loading}>
          {items.length === 0 ? (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={
                loading ? '正在加载' : '还没有保存的单词，复盘查词时选中释义即可保存'
              }
              className="py-10"
            />
          ) : (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {items.map((entry) => (
                <VocabularyCard key={entry.id} entry={entry} />
              ))}
            </div>
          )}
        </Spin>

        <div className="mt-4 flex justify-end">
          <Pagination
            current={data?.page ?? 1}
            pageSize={data?.pageSize ?? DEFAULT_QUERY.pageSize}
            total={data?.total ?? 0}
            showSizeChanger
            showTotal={(total) => `共 ${total} 个单词`}
            onChange={(page, pageSize) =>
              setQuery((prev) => ({ ...prev, page, pageSize }))
            }
          />
        </div>
      </Card>
    </div>
  );
}
