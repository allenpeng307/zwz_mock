import {
  QUESTION_STATUSES,
  type QuestionListQuery,
  type QuestionListResponse,
  type QuestionListItem,
  type QuestionStatus,
} from '@satmock/contracts';
import { Button, Input, Select, Space, Table, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/apiClient';
import {
  QUESTION_STATUS_COLORS,
  QUESTION_STATUS_LABELS,
  difficultyLabel,
  formatDateTime,
} from '../../lib/labels';
import { reportApiError } from '../../lib/report-error';
import { useTaxonomy } from '../../lib/use-taxonomy';

const DEFAULT_QUERY: QuestionListQuery = { page: 1, pageSize: 20 };

// 「按题目」平铺视图：与按试卷视图共用题库数据，便于直接管理单题
export function QuestionFlatList() {
  const navigate = useNavigate();
  const taxonomy = useTaxonomy();
  const [query, setQuery] = useState<QuestionListQuery>(DEFAULT_QUERY);
  const [keywordInput, setKeywordInput] = useState('');
  const [data, setData] = useState<QuestionListResponse | null>(null);
  const [loading, setLoading] = useState(false);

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

  const columns: ColumnsType<QuestionListItem> = [
    {
      title: '题干',
      dataIndex: 'stemPreview',
      render: (text: string, record) => (
        <Space direction="vertical" size={0}>
          <Typography.Text ellipsis className="max-w-[32vw]">
            {text || '（无题干文本）'}
          </Typography.Text>
          <Typography.Text type="secondary" className="text-xs">
            {record.hasPassage ? `含阅读材料 · ${record.id}` : record.id}
          </Typography.Text>
        </Space>
      ),
    },
    {
      title: '来源说明',
      dataIndex: 'sourceNote',
      width: '18%',
      ellipsis: true,
      render: (value: string | null) => value ?? '—',
    },
    {
      title: '题型',
      dataIndex: 'questionType',
      width: 180,
      ellipsis: true,
      render: (value: string | null) => value ?? '—',
    },
    {
      title: '知识点',
      dataIndex: 'knowledgePoint',
      width: '14%',
      ellipsis: true,
      render: (value: string | null) => value ?? '—',
    },
    {
      title: '难度',
      dataIndex: 'difficulty',
      width: 80,
      render: (value: number | null) => difficultyLabel(value),
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 100,
      render: (status: QuestionStatus) => (
        <Tag color={QUESTION_STATUS_COLORS[status]}>{QUESTION_STATUS_LABELS[status]}</Tag>
      ),
    },
    {
      title: '创建时间',
      dataIndex: 'createdAt',
      width: '12%',
      render: (value: string) => formatDateTime(value),
    },
    {
      title: '操作',
      width: 100,
      render: (_, record) => (
        <Button size="small" onClick={() => navigate(`/admin/questions/${record.id}`)}>
          编辑
        </Button>
      ),
    },
  ];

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
        <Input.Search
          allowClear
          placeholder="按题干、题型或知识点搜索"
          style={{ width: 280 }}
          value={keywordInput}
          onChange={(event) => setKeywordInput(event.target.value)}
          onSearch={(value) =>
            setQuery((prev) => ({ ...prev, keyword: value.trim() || undefined, page: 1 }))
          }
        />
      </Space>

      <Table<QuestionListItem>
        rowKey="id"
        loading={loading}
        columns={columns}
        dataSource={data?.items ?? []}
        scroll={{ x: 1100 }}
        pagination={{
          current: data?.page ?? 1,
          pageSize: data?.pageSize ?? 20,
          total: data?.total ?? 0,
          showSizeChanger: true,
          showTotal: (total) => `共 ${total} 题`,
          onChange: (page, pageSize) => setQuery((prev) => ({ ...prev, page, pageSize })),
        }}
      />
    </div>
  );
}
