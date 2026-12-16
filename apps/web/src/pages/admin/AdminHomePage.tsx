import { ReloadOutlined } from '@ant-design/icons';
import type { AdminOverview } from '@satmock/contracts';
import { Button, Card, Col, Row, Space, Statistic, Table, Tag, Typography, message } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ExamCodeTag } from '../../components/ExamCodeTag';
import { api } from '../../lib/apiClient';
import { formatDateTime } from '../../lib/labels';
import { reportApiError } from '../../lib/report-error';

type RecentAttempt = AdminOverview['recentAttempts'][number];

const STATUS_LABELS: Record<RecentAttempt['status'], string> = {
  IN_PROGRESS: '进行中',
  SUBMITTED: '已交卷',
  VOID: '已作废',
};

const STATUS_COLORS: Record<RecentAttempt['status'], string> = {
  IN_PROGRESS: 'blue',
  SUBMITTED: 'green',
  VOID: 'red',
};

export function AdminHomePage() {
  const navigate = useNavigate();
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setOverview(await api.adminOverview());
    } catch (error) {
      reportApiError(error, '加载概览失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const columns: ColumnsType<RecentAttempt> = [
    {
      title: '学生',
      dataIndex: 'studentName',
      width: 150,
      ellipsis: true,
    },
    {
      title: '套题',
      dataIndex: 'examTitle',
      ellipsis: true,
      render: (value: string, record) => (
        <Space size={6}>
          <span>{value}</span>
          {record.examCode ? <ExamCodeTag code={record.examCode} /> : null}
        </Space>
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 100,
      render: (value: RecentAttempt['status']) => (
        <Tag color={STATUS_COLORS[value]}>{STATUS_LABELS[value]}</Tag>
      ),
    },
    {
      title: '得分',
      width: 100,
      render: (_, record) =>
        record.rawScore === null || record.maxScore === null
          ? '—'
          : `${record.rawScore} / ${record.maxScore}`,
    },
    {
      title: '交卷时间',
      dataIndex: 'submittedAt',
      width: 170,
      render: (value: string | null) => (value ? formatDateTime(value) : '未交卷'),
    },
    {
      title: '',
      width: 90,
      render: (_, record) => (
        <Button
          size="small"
          onClick={() => navigate(`/admin/attempts/${record.attemptId}/review`)}
        >
          查看
        </Button>
      ),
    },
  ];

  const stats = overview;
  const card = (title: string, items: { label: string; value: number }[]) => (
    <Card title={title} size="small" loading={loading && !stats} className="h-full">
      <Row gutter={[12, 12]}>
        {items.map((item) => (
          <Col key={item.label} xs={12} md={6}>
            <Statistic title={item.label} value={item.value} />
          </Col>
        ))}
      </Row>
    </Card>
  );

  return (
    <Space direction="vertical" size={16} className="w-full">
      <Card
        title="系统概览"
        size="small"
        extra={
          <Button
            icon={<ReloadOutlined />}
            loading={loading}
            onClick={() => {
              void reload();
              message.destroy();
            }}
          >
            刷新
          </Button>
        }
      >
        <Typography.Text type="secondary">
          统计范围是当前数据库的全部数据，答卷覆盖进行中与已交卷，今日指服务器时区当天开始的答卷。
        </Typography.Text>
      </Card>

      {card('账号', [
        { label: '学生', value: stats?.users.students ?? 0 },
        { label: '教师', value: stats?.users.teachers ?? 0 },
        { label: '管理员', value: stats?.users.admins ?? 0 },
        { label: '已停用', value: stats?.users.disabled ?? 0 },
      ])}

      {card('题库', [
        { label: '题目总数', value: stats?.questions.total ?? 0 },
        { label: '启用', value: stats?.questions.active ?? 0 },
        { label: '草稿', value: stats?.questions.draft ?? 0 },
        { label: '已标记', value: stats?.questions.flagged ?? 0 },
      ])}

      {card('套题', [
        { label: '总数', value: stats?.exams.total ?? 0 },
        { label: '已就绪', value: stats?.exams.ready ?? 0 },
        { label: '草稿', value: stats?.exams.draft ?? 0 },
        { label: '已归档', value: stats?.exams.archived ?? 0 },
      ])}

      {card('答卷', [
        { label: '总数', value: stats?.attempts.total ?? 0 },
        { label: '进行中', value: stats?.attempts.inProgress ?? 0 },
        { label: '已交卷', value: stats?.attempts.submitted ?? 0 },
        { label: '今日开始', value: stats?.attempts.today ?? 0 },
      ])}

      <Card title="最近答卷" size="small" loading={loading && !stats}>
        <Table<RecentAttempt>
          rowKey="attemptId"
          size="small"
          columns={columns}
          dataSource={stats?.recentAttempts ?? []}
          pagination={false}
          locale={{ emptyText: '还没有答卷' }}
        />
      </Card>
    </Space>
  );
}
