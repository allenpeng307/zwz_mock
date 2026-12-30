import { DownOutlined } from '@ant-design/icons';
import type {
  WrongQuestionListQuery,
  WrongQuestionListResponse,
  WrongQuestionListItem,
} from '@satmock/contracts';
import { Button, Card, Empty, Input, Pagination, Select, Space, Spin, Tag, Typography } from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { ExamCodeTag } from '../../components/ExamCodeTag';
import { HtmlPreview } from '../../components/HtmlPreview';
import { api } from '../../lib/apiClient';
import { reportApiError } from '../../lib/report-error';

const DEFAULT_QUERY: WrongQuestionListQuery = {
  page: 1,
  pageSize: 10,
  sortBy: 'submittedAt',
  sortOrder: 'desc',
};

const SORT_OPTIONS = [
  { value: 'submittedAt:desc', label: '错题时间（新到旧）' },
  { value: 'submittedAt:asc', label: '错题时间（旧到新）' },
  { value: 'analysisStatus:asc', label: '待分析优先' },
  { value: 'analysisStatus:desc', label: '已分析优先' },
  { value: 'questionOrder:asc', label: '题目顺序' },
  { value: 'examTitle:asc', label: '套卷名称' },
] as const;

function itemKey(item: WrongQuestionListItem): string {
  return `${item.attemptId}:${item.questionId}`;
}

function htmlToPlainText(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return (doc.body.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function ChoiceLine({
  choiceKey,
  html,
  correct,
  mine,
}: {
  choiceKey: string;
  html: string;
  correct: boolean;
  mine: boolean;
}) {
  const wrongPick = mine && !correct;
  return (
    <div
      className={`flex items-start gap-2.5 rounded-xl border px-3 py-2 ${
        correct
          ? 'border-emerald-400 bg-emerald-50/80'
          : wrongPick
            ? 'border-red-300 bg-red-50/80'
            : 'border-slate-200 bg-white/70'
      }`}
    >
      <span
        className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold ${
          correct
            ? 'border-emerald-500 bg-emerald-500 text-white'
            : wrongPick
              ? 'border-red-400 bg-red-400 text-white'
              : 'border-slate-300 bg-white text-slate-600'
        }`}
      >
        {choiceKey}
      </span>
      <div className="min-w-0 flex-1">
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

function WrongQuestionCard({
  item,
  expanded,
  onToggle,
}: {
  item: WrongQuestionListItem;
  expanded: boolean;
  onToggle: () => void;
}) {
  const previewText = htmlToPlainText(item.passageHtml ?? item.stemHtml);

  return (
    <div
      className={`flex items-stretch gap-4 rounded-2xl border-2 p-4 shadow-[0_10px_24px_rgb(31_68_150/0.08)] backdrop-blur transition ${
        item.analyzed
          ? 'border-emerald-400/90 bg-emerald-50/70 hover:shadow-[0_14px_30px_rgb(16_128_86/0.14)]'
          : 'border-orange-400/90 bg-orange-50/70 hover:shadow-[0_14px_30px_rgb(194_105_18/0.14)]'
      }`}
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-2">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            <Tag className="m-0 !text-[15px] font-semibold">{item.examTitle}</Tag>
            <ExamCodeTag code={item.examCode} className="m-0" />
            <Tag className="m-0">{item.moduleTitle}</Tag>
            <Tag className="m-0">试卷第 {item.orderIndex} 题</Tag>
            <Tag color="geekblue" className="m-0">
              题号 {item.questionNo}
            </Tag>
            {item.questionType ? (
              <Tag color="blue" className="m-0">
                {item.questionType}
              </Tag>
            ) : null}
          </div>
          <Button
            type="text"
            size="small"
            aria-label={expanded ? '收起题目详情' : '展开题目详情'}
            title={expanded ? '收起' : '展开题目详情'}
            onClick={onToggle}
          >
            <DownOutlined
              className={`text-sm text-slate-500 transition-transform ${
                expanded ? 'rotate-180' : ''
              }`}
            />
          </Button>
        </div>

        {expanded ? (
          <div className="mt-3 space-y-3 border-t border-slate-200/80 pt-3">
            {item.passageHtml ? (
              <div className="rounded-xl border border-slate-200 bg-white/65 p-3">
                <div className="mb-1.5 text-xs font-semibold text-slate-500">阅读材料</div>
                <div className="max-h-72 overflow-y-auto">
                  <HtmlPreview html={item.passageHtml} />
                </div>
              </div>
            ) : null}
            <div className="rounded-xl border border-slate-200 bg-white/65 p-3">
              <div className="mb-1.5 text-xs font-semibold text-slate-500">题干</div>
              <HtmlPreview html={item.stemHtml} />
            </div>
            <div className="space-y-2">
              {item.choices.map((choice) => (
                <ChoiceLine
                  key={choice.key}
                  choiceKey={choice.key}
                  html={choice.html}
                  correct={choice.key === item.correctChoiceKey}
                  mine={choice.key === item.myChoiceKey}
                />
              ))}
            </div>
            {item.analysisHtml ? (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/55 p-3">
                <div className="mb-1.5 text-xs font-semibold text-emerald-700">我的错题分析</div>
                <HtmlPreview html={item.analysisHtml} />
              </div>
            ) : null}
          </div>
        ) : (
          <div className="mt-2 truncate break-words text-sm text-slate-600">
            {previewText || '（无材料文本）'}
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-start">
        <Button
          type="primary"
          className="wrong-question-analyze-btn"
          onClick={() =>
            window.open(
              `/student/wrong-questions/${item.attemptId}/${item.questionId}`,
              '_blank',
              'noopener,noreferrer'
            )
          }
        >
          写分析
        </Button>
      </div>
    </div>
  );
}

export function WrongQuestionListPage() {
  const [query, setQuery] = useState<WrongQuestionListQuery>(DEFAULT_QUERY);
  const [keywordInput, setKeywordInput] = useState('');
  const [data, setData] = useState<WrongQuestionListResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setData(await api.listWrongQuestions(query));
    } catch (error) {
      reportApiError(error, '加载错题本失败');
    } finally {
      setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // 错题分析在新窗口保存，回到列表页时重新加载以更新卡片边框与分析状态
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

  const toggleExpanded = (key: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const sortValue = `${query.sortBy ?? 'submittedAt'}:${query.sortOrder ?? 'desc'}`;
  const items = data?.items ?? [];
  const facets = data?.facets;

  return (
    <Space direction="vertical" size={16} className="student-home-stack w-full">
      <Card
        className="glass student-panel"
        title={
          <div className="flex flex-wrap items-baseline gap-3">
            <span>错题本</span>
            <Typography.Text type="secondary" className="text-sm font-normal">
              共 {data?.total ?? 0} 道错题
            </Typography.Text>
          </div>
        }
      >
        <div className="mb-4 flex flex-wrap items-center gap-2.5">
          <Select
            allowClear
            placeholder="全部状态"
            style={{ width: 130 }}
            value={query.status}
            options={[
              { value: 'unanalyzed', label: '待分析' },
              { value: 'analyzed', label: '已分析' },
            ]}
            onChange={(status) =>
              setQuery((prev) => ({ ...prev, status, page: 1 }))
            }
          />
          <Select
            allowClear
            showSearch
            optionFilterProp="label"
            placeholder="全部套卷"
            style={{ width: 240 }}
            value={query.examId}
            options={(facets?.exams ?? []).map((exam) => ({
              value: exam.examId,
              label: exam.title,
            }))}
            onChange={(examId) => setQuery((prev) => ({ ...prev, examId, page: 1 }))}
          />
          <Select
            allowClear
            showSearch
            optionFilterProp="label"
            placeholder="全部题型"
            style={{ width: 200 }}
            value={query.questionType}
            options={(facets?.questionTypes ?? []).map((type) => ({
              value: type,
              label: type,
            }))}
            onChange={(questionType) =>
              setQuery((prev) => ({ ...prev, questionType, page: 1 }))
            }
          />
          <Select
            allowClear
            showSearch
            optionFilterProp="label"
            placeholder="全部知识点"
            style={{ width: 220 }}
            value={query.knowledgePoint}
            options={(facets?.knowledgePoints ?? []).map((point) => ({
              value: point,
              label: point,
            }))}
            onChange={(knowledgePoint) =>
              setQuery((prev) => ({ ...prev, knowledgePoint, page: 1 }))
            }
          />
          <Select
            style={{ width: 190 }}
            value={sortValue}
            options={SORT_OPTIONS.map((option) => ({
              value: option.value,
              label: option.label,
            }))}
            onChange={(value) => {
              const [sortBy, sortOrder] = value.split(':') as [
                NonNullable<WrongQuestionListQuery['sortBy']>,
                NonNullable<WrongQuestionListQuery['sortOrder']>,
              ];
              setQuery((prev) => ({ ...prev, sortBy, sortOrder, page: 1 }));
            }}
          />
          <Input.Search
            allowClear
            placeholder="搜索题号、套卷、题干、题型或知识点"
            style={{ width: 260 }}
            value={keywordInput}
            onChange={(event) => setKeywordInput(event.target.value)}
            onSearch={(value) =>
              setQuery((prev) => ({ ...prev, keyword: value.trim() || undefined, page: 1 }))
            }
          />
          <Button
            type="text"
            onClick={() => {
              setKeywordInput('');
              setQuery(DEFAULT_QUERY);
              setExpanded(new Set());
            }}
          >
            重置
          </Button>
        </div>

        <Spin spinning={loading}>
          {items.length === 0 ? (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={loading ? '正在加载' : '没有符合条件的错题'}
              className="py-10"
            />
          ) : (
            <div className="space-y-3">
              {items.map((item) => {
                const key = itemKey(item);
                return (
                  <WrongQuestionCard
                    key={key}
                    item={item}
                    expanded={expanded.has(key)}
                    onToggle={() => toggleExpanded(key)}
                  />
                );
              })}
            </div>
          )}
        </Spin>

        <div className="mt-4 flex justify-end">
          <Pagination
            current={data?.page ?? 1}
            pageSize={data?.pageSize ?? DEFAULT_QUERY.pageSize}
            total={data?.total ?? 0}
            showSizeChanger
            showTotal={(total) => `共 ${total} 道错题`}
            onChange={(page, pageSize) =>
              setQuery((prev) => ({ ...prev, page, pageSize }))
            }
          />
        </div>
      </Card>
    </Space>
  );
}
