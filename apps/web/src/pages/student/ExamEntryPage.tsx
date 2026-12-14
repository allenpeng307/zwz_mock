import type { ExamEntryPreview, MyAttempt } from '@satmock/contracts';
import {
  Alert,
  Button,
  Card,
  Descriptions,
  Empty,
  Input,
  Pagination,
  Space,
  Tag,
  Typography,
  message,
} from 'antd';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/apiClient';
import type { AttemptRecord } from '../../lib/offline/attempt-record';
import { listAttempts } from '../../lib/offline/db';
import { useOnline } from '../../lib/offline/use-online';
import { ATTEMPT_STATUS_COLORS, ATTEMPT_STATUS_LABELS, formatDateTime, formatDuration } from '../../lib/labels';
import { reportApiError } from '../../lib/report-error';

// 首页卡片只做导航，真正的作答与报告仍在独立页面（新窗口打开）里
const PAGE_SIZE = 30;

type AttemptCard = {
  key: string;
  title: string;
  code: string | null;
  statusText: string;
  statusColor: string;
  progressText: string;
  metaText: string;
  actionText: string;
  href: string | null;
};

function serverAttemptCard(item: MyAttempt): AttemptCard {
  const href =
    item.status === 'IN_PROGRESS'
      ? `/student/attempts/${item.attemptId}`
      : item.reportAvailable
        ? `/student/attempts/${item.attemptId}/report`
        : null;
  const actionText =
    item.status === 'IN_PROGRESS'
      ? '继续作答'
      : item.reportAvailable
        ? '查看报告'
        : item.status === 'VOID'
          ? '答卷已作废'
          : '报告未发布';

  return {
    key: item.attemptId,
    title: item.examTitle,
    code: item.examCode,
    statusText: ATTEMPT_STATUS_LABELS[item.status] ?? item.status,
    statusColor: ATTEMPT_STATUS_COLORS[item.status] ?? 'default',
    progressText:
      item.status === 'IN_PROGRESS'
        ? `${item.moduleDone} / ${item.moduleTotal} 模块 · 已答 ${item.answeredCount} / ${item.questionTotal} 题`
        : item.reportAvailable && item.rawScore !== null && item.maxScore !== null
          ? `得分 ${item.rawScore} / ${item.maxScore}`
          : `${item.questionTotal} 题`,
    metaText:
      item.status === 'IN_PROGRESS'
        ? `开始于 ${formatDateTime(item.startedAt)}`
        : item.submittedAt
          ? `交卷于 ${formatDateTime(item.submittedAt)}`
          : `开始于 ${formatDateTime(item.startedAt)}`,
    actionText,
    href,
  };
}

function localAttemptCard(record: AttemptRecord): AttemptCard {
  return {
    key: `local-${record.attemptId}`,
    title: record.examTitle,
    code: record.examCode ?? null,
    statusText: record.submittedAtMs === null ? '本机未交卷' : '本机待上传',
    statusColor: record.submittedAtMs === null ? 'blue' : 'orange',
    progressText: '本机保存的作答记录，联网后会自动同步',
    metaText: `上次保存 ${new Date(record.updatedAtMs).toLocaleString('zh-CN', { hour12: false })}`,
    actionText: record.submittedAtMs === null ? '继续作答' : '查看上传状态',
    href: `/student/attempts/${record.attemptId}`,
  };
}

export function ExamEntryPage() {
  const navigate = useNavigate();
  const online = useOnline();
  const [code, setCode] = useState('');
  const [preview, setPreview] = useState<ExamEntryPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [joining, setJoining] = useState(false);
  const [localAttempts, setLocalAttempts] = useState<AttemptRecord[]>([]);
  const [myAttempts, setMyAttempts] = useState<MyAttempt[]>([]);
  const [attemptsLoading, setAttemptsLoading] = useState(true);
  const [attemptKeyword, setAttemptKeyword] = useState('');
  const [attemptPage, setAttemptPage] = useState(1);

  useEffect(() => {
    void listAttempts().then((records) =>
      setLocalAttempts(
        records
          .filter((record) => record.uploadedAtMs === null)
          .sort((left, right) => right.updatedAtMs - left.updatedAtMs)
      )
    );
  }, []);

  useEffect(() => {
    if (!online) {
      setAttemptsLoading(false);
      return;
    }
    let cancelled = false;
    api
      .listMyAttempts()
      .then((response) => {
        if (!cancelled) setMyAttempts(response.items);
      })
      .catch((error: unknown) => reportApiError(error, '加载我的套卷失败'))
      .finally(() => {
        if (!cancelled) setAttemptsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [online]);

  const lookup = async () => {
    const trimmed = code.trim();
    if (!trimmed) {
      message.warning('请输入试卷短码');
      return;
    }
    setLoading(true);
    try {
      setPreview(await api.previewExam(trimmed));
    } catch (error) {
      setPreview(null);
      reportApiError(error, '查询试卷失败');
    } finally {
      setLoading(false);
    }
  };

  const join = async () => {
    setJoining(true);
    try {
      const result = await api.joinExam(code.trim());
      navigate(`/student/attempts/${result.attemptId}`);
    } catch (error) {
      reportApiError(error, '进入考试失败');
    } finally {
      setJoining(false);
    }
  };

  const knownAttempts = new Set(myAttempts.map((item) => item.attemptId));
  // 「最近打开」以最后一次进度上报为准，没有进度时退回开始时间
  const openedAt = (item: MyAttempt) =>
    new Date(item.lastProgressAt ?? item.startedAt).getTime();
  const serverCards = [...myAttempts]
    .sort((left, right) => openedAt(right) - openedAt(left))
    .map(serverAttemptCard);
  const cards = [
    ...localAttempts.filter((record) => !knownAttempts.has(record.attemptId)).map(localAttemptCard),
    ...serverCards,
  ];

  const attemptSearch = attemptKeyword.trim().toLowerCase();
  const filteredCards =
    attemptSearch.length === 0
      ? cards
      : cards.filter(
          (item) =>
            item.title.toLowerCase().includes(attemptSearch) ||
            (item.code ?? '').toLowerCase().includes(attemptSearch)
        );
  const maxPage = Math.max(1, Math.ceil(filteredCards.length / PAGE_SIZE));
  const pagedCards = filteredCards.slice((attemptPage - 1) * PAGE_SIZE, attemptPage * PAGE_SIZE);

  useEffect(() => {
    if (attemptPage > maxPage) setAttemptPage(maxPage);
  }, [attemptPage, maxPage]);

  return (
    <Space direction="vertical" size={16} className="w-full">
      <Card>
        <div className="mx-auto w-full max-w-xl text-center">
          <Typography.Title level={3} className="!mb-1">
            输入试卷短码
          </Typography.Title>
          <Typography.Paragraph type="secondary" className="!mb-4">
            拿到老师给的短码后在这里查询，进入考试或继续上次的作答
          </Typography.Paragraph>
          <Space.Compact className="w-full">
            <Input
              size="large"
              value={code}
              placeholder="输入 6 位试卷短码"
              onChange={(event) => setCode(event.target.value)}
              onPressEnter={() => void lookup()}
            />
            <Button type="primary" size="large" loading={loading} onClick={() => void lookup()}>
              查询试卷
            </Button>
          </Space.Compact>
        </div>
      </Card>

      {online ? null : (
        <Alert
          type="warning"
          showIcon
          message="当前处于离线状态"
          description="查询短码与进入新考试需要联网；本机已缓存的考试可以直接进入。"
        />
      )}

      {preview ? (
        <Card
          className="mx-auto w-full max-w-3xl"
          title={
            <Space>
              <span>{preview.examTitle}</span>
              <Tag color="purple">{preview.code}</Tag>
            </Space>
          }
        >
          <Descriptions column={3} size="small">
            <Descriptions.Item label="题数">{preview.questionCount}</Descriptions.Item>
            <Descriptions.Item label="模块数">{preview.moduleCount}</Descriptions.Item>
            <Descriptions.Item label="总时长">{formatDuration(preview.totalSec)}</Descriptions.Item>
          </Descriptions>

          <Space direction="vertical" size={12} className="mt-4 w-full">
            {preview.joinBlockedReason ? (
              <Alert type="warning" showIcon message={preview.joinBlockedReason} />
            ) : null}
            {!preview.joinBlockedReason && preview.attemptStatus === 'IN_PROGRESS' ? (
              <Alert type="info" showIcon message="你有一份进行中的答卷，继续作答即可" />
            ) : null}

            <Space>
              <Button
                type="primary"
                size="large"
                loading={joining}
                disabled={!preview.canJoinNow}
                onClick={() => void join()}
              >
                {preview.attemptStatus === 'IN_PROGRESS' ? '继续考试' : '开始考试'}
              </Button>
              {preview.attemptStatus === 'SUBMITTED' && preview.attemptId ? (
                <Button
                  size="large"
                  onClick={() => navigate(`/student/attempts/${preview.attemptId}/report`)}
                >
                  查看报告
                </Button>
              ) : null}
              <Typography.Text type="secondary">
                {preview.iAmInRoster ? '你已在本套题的应考名单中' : '你不在本套题的应考名单中'}
              </Typography.Text>
            </Space>
          </Space>
        </Card>
      ) : null}

      <Card
        title="我的套卷"
        loading={attemptsLoading}
        extra={
          <Input.Search
            allowClear
            placeholder="搜索套卷名称或短码"
            style={{ width: 240 }}
            onSearch={(value) => {
              setAttemptKeyword(value);
              setAttemptPage(1);
            }}
          />
        }
      >
        {pagedCards.length === 0 ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={
              attemptSearch.length > 0
                ? '没有匹配的套卷'
                : online
                  ? '还没有做过或未完成的套卷'
                  : '离线状态下只能查看本机保存的考试'
            }
          />
        ) : (
          <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(220px,1fr))]">
            {pagedCards.map((item) => {
              const href = item.href;
              return (
                <Card
                  key={item.key}
                  size="small"
                  hoverable={href !== null}
                  className={href === null ? 'opacity-70' : undefined}
                  onClick={
                    href === null
                      ? undefined
                      : () => window.open(href, '_blank', 'noopener,noreferrer')
                  }
                >
                  <div className="flex h-full flex-col gap-2">
                    <div className="flex items-start justify-between gap-2">
                      <Typography.Text strong className="line-clamp-2" title={item.title}>
                        {item.title}
                      </Typography.Text>
                      <Tag color={item.statusColor} className="!mr-0 shrink-0">
                        {item.statusText}
                      </Tag>
                    </div>
                    {item.code ? (
                      <div>
                        <Tag color="purple">{item.code}</Tag>
                      </div>
                    ) : null}
                    <Typography.Text type="secondary" className="text-xs">
                      {item.progressText}
                    </Typography.Text>
                    <Typography.Text type="secondary" className="text-xs">
                      {item.metaText}
                    </Typography.Text>
                    <div className="mt-auto pt-1">
                      <Typography.Text
                        className={href === null ? 'text-xs text-slate-400' : 'text-xs text-blue-600'}
                      >
                        {item.actionText}
                        {href === null ? '' : ' ↗'}
                      </Typography.Text>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}

        <div className="mt-4 flex justify-end">
          <Pagination
            current={attemptPage}
            pageSize={PAGE_SIZE}
            total={filteredCards.length}
            showSizeChanger={false}
            hideOnSinglePage={false}
            onChange={(nextPage) => setAttemptPage(nextPage)}
          />
        </div>
      </Card>
    </Space>
  );
}
