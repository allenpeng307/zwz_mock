import { DownOutlined } from '@ant-design/icons';
import {
  QUESTION_STATUSES,
  type QuestionListQuery,
  type QuestionListResponse,
  type QuestionListItem,
  type QuestionStatus,
} from '@satmock/contracts';
import { Button, Empty, Input, Pagination, Select, Space, Spin, Tag } from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { QuestionInlineDetail } from '../../components/QuestionInlineDetail';
import { api } from '../../lib/apiClient';
import { useAuthStore } from '../../lib/auth-store';
import {
  QUESTION_STATUS_COLORS,
  QUESTION_STATUS_LABELS,
  formatDurationMs,
  formatPercent,
} from '../../lib/labels';
import { reportApiError } from '../../lib/report-error';
import { useTaxonomy } from '../../lib/use-taxonomy';

const DEFAULT_QUERY: QuestionListQuery = { page: 1, pageSize: 20 };

const SORT_OPTIONS = [
  { value: 'createdAt:desc', label: '最新录入' },
  { value: 'accuracy:desc', label: '正确率从高到低' },
  { value: 'accuracy:asc', label: '正确率从低到高' },
] as const;

// 「按题目」平铺视图：与按试卷视图共用题库数据，便于直接管理单题
export function QuestionFlatList() {
  const navigate = useNavigate();
  const taxonomy = useTaxonomy();
  const canEdit = useAuthStore((state) => state.user?.role === 'ADMIN');
  const [query, setQuery] = useState<QuestionListQuery>(DEFAULT_QUERY);
  const [keywordInput, setKeywordInput] = useState('');
  const [data, setData] = useState<QuestionListResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setData(await api.listQuestions(query));
    } catch (error) {
      reportApiError(error, '加载题目失败');
    } finally {
      setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const toggleExpanded = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const items = data?.items ?? [];
  const sortValue =
    query.sortBy === 'accuracy' ? `accuracy:${query.sortOrder ?? 'desc'}` : 'createdAt:desc';

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Space className="mb-3" wrap>
        <Select
          allowClear
          placeholder="全部状态"
          style={{ width: 160 }}
          value={query.status}
          options={QUESTION_STATUSES.map((status) => ({
            value: status,
            label: QUESTION_STATUS_LABELS[status],
          }))}
          onChange={(status) => setQuery((prev) => ({ ...prev, status, page: 1 }))}
        />
        <Select
          allowClear
          showSearch
          optionFilterProp="label"
          placeholder="全部题型"
          style={{ width: 220 }}
          value={query.questionType}
          options={taxonomy.questionTypes.map((type) => ({ value: type, label: type }))}
          onChange={(questionType) => setQuery((prev) => ({ ...prev, questionType, page: 1 }))}
        />
        <Select
          allowClear
          showSearch
          optionFilterProp="label"
          placeholder="全部知识点"
          style={{ width: 260 }}
          value={query.knowledgePoint}
          options={taxonomy.knowledgePoints.map((point) => ({ value: point, label: point }))}
          onChange={(knowledgePoint) => setQuery((prev) => ({ ...prev, knowledgePoint, page: 1 }))}
        />
        <Select
          style={{ width: 190 }}
          value={sortValue}
          options={SORT_OPTIONS.map((option) => ({ value: option.value, label: option.label }))}
          onChange={(value) => {
            const [sortBy, sortOrder] = value.split(':') as [
              NonNullable<QuestionListQuery['sortBy']>,
              NonNullable<QuestionListQuery['sortOrder']>,
            ];
            setQuery((prev) => ({ ...prev, sortBy, sortOrder, page: 1 }));
          }}
        />
        <Input.Search
          allowClear
          placeholder="搜索题号、所属试卷、阅读材料、题干、题型或知识点"
          style={{ width: 320 }}
          value={keywordInput}
          onChange={(event) => setKeywordInput(event.target.value)}
          onSearch={(value) =>
            setQuery((prev) => ({ ...prev, keyword: value.trim() || undefined, page: 1 }))
          }
        />
      </Space>

      <Spin spinning={loading}>
        {items.length === 0 ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={loading ? '正在加载' : '没有符合条件的题目'}
            className="py-10"
          />
        ) : (
          <div className="space-y-2">
            {items.map((item: QuestionListItem) => {
              const isExpanded = expanded.has(item.id);
              return (
                <div
                  key={item.id}
                  className={`rounded-lg border p-3 transition ${
                    isExpanded
                      ? 'border-slate-300 bg-slate-50/70'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Tag color="geekblue" className="m-0">
                          {item.questionNo}
                        </Tag>
                        {item.questionType && (
                          <Tag color="blue" className="m-0">
                            {item.questionType}
                          </Tag>
                        )}
                        {item.knowledgePoint && (
                          <Tag className="m-0">{item.knowledgePoint}</Tag>
                        )}
                        <Tag
                          color={QUESTION_STATUS_COLORS[item.status as QuestionStatus]}
                          className="m-0"
                        >
                          {QUESTION_STATUS_LABELS[item.status as QuestionStatus]}
                        </Tag>
                        {item.hasPassage ? <Tag className="m-0">含材料</Tag> : null}
                        <span className="text-xs text-slate-500">
                          正确率
                          <span className="ml-1 font-medium text-slate-800">
                            {formatPercent(item.stat?.accuracy ?? null)}
                          </span>
                        </span>
                        <span className="text-xs text-slate-500">
                          中位用时
                          <span className="ml-1 font-medium text-slate-800">
                            {formatDurationMs(item.stat?.medianTimeMs ?? null)}
                          </span>
                        </span>
                      </div>
                      {!isExpanded ? (
                        <div className="mt-1 truncate text-sm text-slate-700">
                          {item.passagePreview || '（无阅读材料）'}
                        </div>
                      ) : null}
                      <div className="mt-1 truncate text-xs text-slate-400">
                        {item.sourceNote ?? item.id}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        size="small"
                        disabled={!canEdit}
                        title={canEdit ? undefined : '仅管理员可编辑题目'}
                        onClick={() => navigate(`/admin/questions/${item.id}`)}
                      >
                        编辑
                      </Button>
                      <Button
                        type="text"
                        size="small"
                        aria-label={isExpanded ? '收起题目详情' : '展开题目详情'}
                        title={isExpanded ? '收起' : '展开题目详情'}
                        onClick={() => toggleExpanded(item.id)}
                      >
                        <DownOutlined
                          className={`text-xs text-slate-500 transition-transform ${
                            isExpanded ? 'rotate-180' : ''
                          }`}
                        />
                      </Button>
                    </div>
                  </div>
                  {isExpanded ? (
                    <div className="mt-3 border-t border-slate-200 pt-3">
                      <QuestionInlineDetail questionId={item.id} />
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </Spin>

      <div className="mt-4 flex justify-end">
        <Pagination
          current={data?.page ?? 1}
          pageSize={data?.pageSize ?? 20}
          total={data?.total ?? 0}
          showSizeChanger
          showTotal={(total) => `共 ${total} 题`}
          onChange={(page, pageSize) => setQuery((prev) => ({ ...prev, page, pageSize }))}
        />
      </div>
    </div>
  );
}
