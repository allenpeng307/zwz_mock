import { PlusOutlined } from '@ant-design/icons';
import type { ExamSummary } from '@satmock/contracts';
import {
  Button,
  Card,
  Input,
  Pagination,
  Popconfirm,
  Space,
  Switch,
  Table,
  Tag,
  Tooltip,
  Typography,
  message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ViewToggle, type ViewMode } from '../../components/ViewToggle';
import { ApiError, api } from '../../lib/apiClient';
import { EXAM_STATUS_LABELS, formatDateTime, formatDuration } from '../../lib/labels';
import { reportApiError } from '../../lib/report-error';

const PAGE_SIZE = 30;

// 新建套题先落到编辑页，标题在那里修改
function defaultExamTitle(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `未命名套题 ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

export function ExamListPage() {
  const navigate = useNavigate();
  const [items, setItems] = useState<ExamSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [view, setView] = useState<ViewMode>('list');
  const [page, setPage] = useState(1);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const response = await api.listExams(showArchived, keyword.trim());
      setItems(response.items);
    } catch (error) {
      reportApiError(error, '加载套题失败');
    } finally {
      setLoading(false);
    }
  }, [showArchived, keyword]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const create = async () => {
    setCreating(true);
    try {
      const detail = await api.createExam(defaultExamTitle());
      navigate(`/admin/exams/${detail.id}`);
    } catch (error) {
      reportApiError(error, '创建套题失败');
    } finally {
      setCreating(false);
    }
  };

  const changeArchive = async (record: ExamSummary, archived: boolean) => {
    setBusyId(record.id);
    try {
      if (archived) await api.archiveExam(record.id);
      else await api.restoreExam(record.id);
      message.success(archived ? '已归档' : '已恢复');
      await reload();
    } catch (error) {
      reportApiError(error, archived ? '归档失败' : '恢复失败');
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (record: ExamSummary) => {
    setBusyId(record.id);
    try {
      await api.deleteExam(record.id);
      message.success('套题已永久删除');
      await reload();
    } catch (error) {
      if (error instanceof ApiError && error.code === 'EXAM_HAS_ATTEMPTS') {
        message.error(error.message);
      } else {
        reportApiError(error, '删除套题失败');
      }
    } finally {
      setBusyId(null);
    }
  };

  const copyCode = async (event: { stopPropagation: () => void }, code: string | null) => {
    event.stopPropagation();
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      message.success(`短码 ${code} 已复制`);
    } catch {
      message.error('复制失败，请手动选择短码复制');
    }
  };

  const columns: ColumnsType<ExamSummary> = [
    {
      title: '标题',
      dataIndex: 'title',
      render: (value: string, record) => (
        <Space size={8}>
          <span>{value}</span>
          {record.archivedAt ? <Tag color="orange">已归档</Tag> : null}
        </Space>
      ),
    },
    {
      title: '短码',
      dataIndex: 'code',
      width: 110,
      render: (code: string | null) =>
        code ? (
          <Tooltip title="点击复制短码">
            <Tag
              color="purple"
              className="cursor-pointer select-none"
              onClick={(event) => void copyCode(event, code)}
            >
              {code}
            </Tag>
          </Tooltip>
        ) : (
          <Tag>未生成</Tag>
        ),
    },
    { title: '模块数', dataIndex: 'moduleCount', width: 100 },
    { title: '题数', dataIndex: 'questionCount', width: 100 },
    {
      title: '总时长',
      dataIndex: 'totalSec',
      width: 140,
      render: (value: number) => formatDuration(value),
    },
    {
      title: '应考 / 已交卷',
      width: 140,
      render: (_, record) => `${record.rosterCount} / ${record.submittedCount}`,
    },
    {
      title: '答卷数',
      dataIndex: 'attemptCount',
      width: 100,
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 110,
      render: (status: ExamSummary['status']) => (
        <Tag color={status === 'READY' ? 'green' : 'default'}>{EXAM_STATUS_LABELS[status]}</Tag>
      ),
    },
    {
      title: '更新时间',
      dataIndex: 'updatedAt',
      width: 180,
      render: (value: string) => formatDateTime(value),
    },
    {
      title: '操作',
      width: 250,
      render: (_, record) => (
        <Space size={8}>
          <Button size="small" onClick={() => navigate(`/admin/exams/${record.id}`)}>
            打开
          </Button>
          <Button
            size="small"
            loading={busyId === record.id}
            onClick={() => void changeArchive(record, record.archivedAt === null)}
          >
            {record.archivedAt ? '恢复' : '归档'}
          </Button>
          {record.attemptCount > 0 ? (
            <Tooltip title="已有答卷的套题只能归档，不能删除">
              <Button size="small" disabled>
                删除
              </Button>
            </Tooltip>
          ) : (
            <Popconfirm
              title="永久删除这套题"
              description="分节、Module、选题与名单会一起清除，不能恢复。"
              okText="永久删除"
              okButtonProps={{ danger: true }}
              cancelText="取消"
              onConfirm={() => void remove(record)}
            >
              <Button size="small" danger>
                删除
              </Button>
            </Popconfirm>
          )}
        </Space>
      ),
    },
  ];

  const maxPage = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  useEffect(() => {
    if (page > maxPage) setPage(maxPage);
  }, [page, maxPage]);
  const pagedItems = items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <Card
      title="套题"
      extra={
        <Space size={16}>
          <Input.Search
            allowClear
            placeholder="搜索标题或短码"
            style={{ width: 240 }}
            onSearch={(value) => {
              setKeyword(value);
              setPage(1);
            }}
          />
          <ViewToggle value={view} onChange={setView} />
          <Space size={8}>
            <Switch
              checked={showArchived}
              onChange={(checked) => {
                setShowArchived(checked);
                setPage(1);
              }}
            />
            <span>显示已归档</span>
          </Space>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            loading={creating}
            onClick={() => void create()}
          >
            新建套题
          </Button>
        </Space>
      }
    >
      {view === 'list' ? (
        <Table<ExamSummary>
          rowKey="id"
          loading={loading}
          columns={columns}
          dataSource={pagedItems}
          pagination={false}
        />
      ) : (
        <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(260px,1fr))]">
          {pagedItems.map((record) => (
            <Card
              key={record.id}
              size="small"
              hoverable
              loading={loading}
              onClick={() => navigate(`/admin/exams/${record.id}`)}
            >
              <div className="flex h-full flex-col gap-2">
                <div className="flex items-start justify-between gap-2">
                  <Typography.Text strong className="line-clamp-2" title={record.title}>
                    {record.title}
                  </Typography.Text>
                  <Space size={4} className="shrink-0">
                    {record.archivedAt ? <Tag color="orange">已归档</Tag> : null}
                    <Tag color={record.status === 'READY' ? 'green' : 'default'}>
                      {EXAM_STATUS_LABELS[record.status]}
                    </Tag>
                  </Space>
                </div>
                <div>
                  {record.code ? (
                    <Tooltip title="点击复制短码">
                      <Tag
                        color="purple"
                        className="cursor-pointer select-none"
                        onClick={(event) => void copyCode(event, record.code)}
                      >
                        {record.code}
                      </Tag>
                    </Tooltip>
                  ) : (
                    <Tag>未生成短码</Tag>
                  )}
                </div>
                <Typography.Text type="secondary" className="text-xs">
                  {record.moduleCount} 个模块 · {record.questionCount} 题 ·{' '}
                  {formatDuration(record.totalSec)}
                </Typography.Text>
                <Typography.Text type="secondary" className="text-xs">
                  应考 {record.rosterCount} · 答卷 {record.attemptCount} · 已交 {record.submittedCount}
                </Typography.Text>
                <Typography.Text type="secondary" className="text-xs">
                  更新于 {formatDateTime(record.updatedAt)}
                </Typography.Text>
                <div
                  className="mt-auto flex flex-wrap gap-2 pt-1"
                  onClick={(event) => event.stopPropagation()}
                >
                  <Button size="small" onClick={() => navigate(`/admin/exams/${record.id}`)}>
                    打开
                  </Button>
                  <Button
                    size="small"
                    loading={busyId === record.id}
                    onClick={() => void changeArchive(record, record.archivedAt === null)}
                  >
                    {record.archivedAt ? '恢复' : '归档'}
                  </Button>
                  {record.attemptCount > 0 ? (
                    <Tooltip title="已有答卷的套题只能归档，不能删除">
                      <Button size="small" disabled>
                        删除
                      </Button>
                    </Tooltip>
                  ) : (
                    <Popconfirm
                      title="永久删除这套题"
                      description="分节、Module、选题与名单会一起清除，不能恢复。"
                      okText="永久删除"
                      okButtonProps={{ danger: true }}
                      cancelText="取消"
                      onConfirm={() => void remove(record)}
                    >
                      <Button size="small" danger>
                        删除
                      </Button>
                    </Popconfirm>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <div className="mt-4 flex justify-end">
        <Pagination
          current={page}
          pageSize={PAGE_SIZE}
          total={items.length}
          showSizeChanger={false}
          hideOnSinglePage={false}
          onChange={(nextPage) => setPage(nextPage)}
        />
      </div>
    </Card>
  );
}
