import { ClockCircleOutlined, FileTextOutlined } from '@ant-design/icons';
import type { ExamEntryPreview, MyAttempt } from '@satmock/contracts';
import {
  Alert,
  Button,
  Card,
  Empty,
  Input,
  Pagination,
  Space,
  Tag,
  Typography,
  message,
} from 'antd';
import { useEffect, useRef, useState } from 'react';
import { ExamCodeTag } from '../../components/ExamCodeTag';
import { api } from '../../lib/apiClient';
import { useLiquidGlass } from '../../lib/glass-lens';
import type { AttemptRecord } from '../../lib/offline/attempt-record';
import { listAttempts } from '../../lib/offline/db';
import { useOnline } from '../../lib/offline/use-online';
import { ATTEMPT_STATUS_COLORS, ATTEMPT_STATUS_LABELS, formatDateTime, formatDuration } from '../../lib/labels';
import { reportApiError } from '../../lib/report-error';

// 首页卡片只做导航，真正的作答与报告仍在独立页面（新窗口打开）里
const PAGE_SIZE = 30;

type AttemptRedoInfo = {
  canStart: boolean;
  blockedReason: string | null;
  latestPractice: MyAttempt['latestPractice'];
};

type AttemptCardTone = 'unsubmitted' | 'submitted' | 'reviewed' | 'void';

type AttemptCard = {
  key: string;
  attemptId: string | null;
  title: string;
  code: string | null;
  statusText: string;
  statusColor: string;
  tone: AttemptCardTone;
  progressText: string;
  metaText: string;
  actionText: string;
  href: string | null;
  redo: AttemptRedoInfo | null;
  sortAtMs: number;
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
  const sortAt =
    item.status === 'IN_PROGRESS'
      ? (item.lastProgressAt ?? item.startedAt)
      : (item.submittedAt ?? item.lastProgressAt ?? item.startedAt);
  const showRedo =
    (item.status === 'SUBMITTED' || item.status === 'REVIEWED') &&
    item.reportAvailable &&
    item.wrongQuestionCount > 0;

  const tone: AttemptCardTone =
    item.status === 'REVIEWED'
      ? 'reviewed'
      : item.status === 'SUBMITTED'
        ? 'submitted'
        : item.status === 'VOID'
          ? 'void'
          : 'unsubmitted';

  return {
    key: item.attemptId,
    attemptId: item.attemptId,
    title: item.examTitle,
    code: item.examCode,
    statusText: ATTEMPT_STATUS_LABELS[item.status] ?? item.status,
    statusColor: ATTEMPT_STATUS_COLORS[item.status] ?? 'default',
    tone,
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
    redo: showRedo
      ? {
          canStart: item.canRedoWrongQuestions,
          blockedReason: item.redoBlockedReason,
          latestPractice: item.latestPractice,
        }
      : null,
    sortAtMs: Date.parse(sortAt) || 0,
  };
}

function localAttemptCard(record: AttemptRecord): AttemptCard {
  return {
    key: `local-${record.attemptId}`,
    attemptId: null,
    title: record.examTitle,
    code: record.examCode ?? null,
    statusText: record.submittedAtMs === null ? '本机未交卷' : '本机待上传',
    statusColor: 'orange',
    tone: record.submittedAtMs === null ? 'unsubmitted' : 'submitted',
    progressText: '本机保存的作答记录，联网后会自动同步',
    metaText: `上次保存 ${new Date(record.updatedAtMs).toLocaleString('zh-CN', { hour12: false })}`,
    actionText: record.submittedAtMs === null ? '继续作答' : '查看上传状态',
    href: `/student/attempts/${record.attemptId}`,
    redo: null,
    sortAtMs: record.updatedAtMs,
  };
}

export function ExamEntryPage() {
  const online = useOnline();
  const pageRef = useRef<HTMLDivElement | null>(null);
  useLiquidGlass(pageRef);
  const [code, setCode] = useState('');
  const [preview, setPreview] = useState<ExamEntryPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [joining, setJoining] = useState(false);
  const [localAttempts, setLocalAttempts] = useState<AttemptRecord[]>([]);
  const [myAttempts, setMyAttempts] = useState<MyAttempt[]>([]);
  const [attemptsLoading, setAttemptsLoading] = useState(true);
  const [attemptKeyword, setAttemptKeyword] = useState('');
  const [attemptPage, setAttemptPage] = useState(1);
  const [redoStartingAttemptId, setRedoStartingAttemptId] = useState<string | null>(null);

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
    const nextWindow = window.open('about:blank', '_blank');
    if (!nextWindow) {
      message.warning('浏览器拦截了新窗口，请允许本站弹出窗口');
      return;
    }
    nextWindow.opener = null;
    setJoining(true);
    try {
      const result = await api.joinExam(code.trim());
      if (!nextWindow.closed) {
        nextWindow.location.replace(`/student/attempts/${result.attemptId}`);
      }
    } catch (error) {
      if (!nextWindow.closed) nextWindow.close();
      reportApiError(error, '进入考试失败');
    } finally {
      setJoining(false);
    }
  };

  const startRedoWrongQuestions = async (attemptId: string) => {
    const nextWindow = window.open('about:blank', '_blank');
    if (!nextWindow) {
      message.warning('浏览器拦截了新窗口，请允许本站弹出窗口');
      return;
    }
    nextWindow.opener = null;
    setRedoStartingAttemptId(attemptId);
    try {
      const session = await api.startWrongPractice(attemptId);
      if (!nextWindow.closed) {
        nextWindow.location.replace(`/student/wrong-practices/${session.id}`);
      }
    } catch (error) {
      if (!nextWindow.closed) nextWindow.close();
      reportApiError(error, '进入错题重做失败');
    } finally {
      setRedoStartingAttemptId(null);
    }
  };

  const openPractice = (practice: NonNullable<MyAttempt['latestPractice']>) => {
    const path =
      practice.status === 'SUBMITTED'
        ? `/student/wrong-practices/${practice.practiceId}/result`
        : `/student/wrong-practices/${practice.practiceId}`;
    window.open(path, '_blank', 'noopener,noreferrer');
  };

  const knownAttempts = new Set(myAttempts.map((item) => item.attemptId));
  const serverCards = myAttempts.map(serverAttemptCard);
  const cards = [
    ...localAttempts.filter((record) => !knownAttempts.has(record.attemptId)).map(localAttemptCard),
    ...serverCards,
  ].sort((left, right) => right.sortAtMs - left.sortAtMs);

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

  const previewAttemptRecord = preview?.attemptId
    ? (myAttempts.find((item) => item.attemptId === preview.attemptId) ?? null)
    : null;
  const previewReportUnavailable =
    previewAttemptRecord !== null && !previewAttemptRecord.reportAvailable;
  const previewSubmitted = preview?.attemptStatus === 'SUBMITTED';

  return (
    <Space ref={pageRef} direction="vertical" size={16} className="student-home-stack w-full">
      <Card className="glass student-panel student-query-card">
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

          {preview ? (
            <div className="student-preview-result">
              <div className="student-preview-heading">
                <span className="student-preview-icon">
                  <FileTextOutlined />
                </span>
                <h2 className="student-preview-title">{preview.examTitle}</h2>
                <ExamCodeTag code={preview.code} className="student-preview-code" />
              </div>

              <div className="student-preview-stats">
                <div className="student-preview-stat">
                  <span className="student-preview-stat-label">模块数</span>
                  <span className="student-preview-stat-value">{preview.moduleCount}</span>
                </div>
                <div className="student-preview-stat">
                  <span className="student-preview-stat-label">题数</span>
                  <span className="student-preview-stat-value">{preview.questionCount}</span>
                </div>
                <div className="student-preview-stat">
                  <span className="student-preview-stat-label">总时长</span>
                  <span className="student-preview-stat-value">{formatDuration(preview.totalSec)}</span>
                </div>
              </div>

              {previewSubmitted ? (
                <>
                  <div className="student-preview-messages">
                    {preview.joinBlockedReason ? (
                      <div className="student-preview-note student-preview-note--neutral">
                        {preview.joinBlockedReason}
                      </div>
                    ) : null}
                    {previewReportUnavailable ? (
                      <div className="student-preview-note student-preview-note--pending">
                        <ClockCircleOutlined />
                        暂时未公布测试结果
                      </div>
                    ) : null}
                  </div>
                  <div className="student-preview-actions">
                    {preview.attemptId ? (
                      <Button
                        type={previewReportUnavailable ? 'default' : 'primary'}
                        size="large"
                        icon={<FileTextOutlined />}
                        onClick={() =>
                          window.open(
                            `/student/attempts/${preview.attemptId}/report`,
                            '_blank',
                            'noopener,noreferrer'
                          )
                        }
                      >
                        查看报告
                      </Button>
                    ) : null}
                    <Typography.Text type="secondary" className="student-preview-roster">
                      {preview.iAmInRoster ? '你已在本套题的应考名单中' : '你不在本套题的应考名单中'}
                    </Typography.Text>
                  </div>
                </>
              ) : (
                <>
                  {preview.joinBlockedReason || preview.attemptStatus === 'IN_PROGRESS' ? (
                    <div className="student-preview-messages">
                      {preview.joinBlockedReason ? (
                        <Alert type="warning" showIcon message={preview.joinBlockedReason} />
                      ) : null}
                      {!preview.joinBlockedReason && preview.attemptStatus === 'IN_PROGRESS' ? (
                        <Alert type="info" showIcon message="你有一份进行中的答卷，继续作答即可" />
                      ) : null}
                    </div>
                  ) : null}
                  <div className="student-preview-actions">
                    {preview.attemptStatus !== 'VOID' ? (
                      <Button
                        type="primary"
                        size="large"
                        autoInsertSpace={false}
                        loading={joining}
                        disabled={!preview.canJoinNow}
                        onClick={() => void join()}
                      >
                        {preview.attemptStatus === 'IN_PROGRESS' ? '继续作答' : '开始'}
                      </Button>
                    ) : null}
                    <Typography.Text type="secondary" className="student-preview-roster">
                      {preview.iAmInRoster ? '你已在本套题的应考名单中' : '你不在本套题的应考名单中'}
                    </Typography.Text>
                  </div>
                </>
              )}
            </div>
          ) : null}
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

      <Card
        title="我的套卷"
        loading={attemptsLoading}
        className="glass student-panel student-attempts-card"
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
              const redo = item.redo;
              const latestPractice = redo?.latestPractice ?? null;
              return (
                <Card
                  key={item.key}
                  size="small"
                  className={`student-attempt-card student-attempt-card--${item.tone}${
                    href === null ? ' opacity-70' : ' student-attempt-card--actionable'
                  }`}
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
                        <ExamCodeTag code={item.code} />
                      </div>
                    ) : null}
                    <Typography.Text type="secondary" className="text-xs">
                      {item.progressText}
                    </Typography.Text>
                    <Typography.Text type="secondary" className="text-xs">
                      {item.metaText}
                    </Typography.Text>
                    {latestPractice ? (
                      <button
                        type="button"
                        className="student-practice-result-link"
                        onClick={() => openPractice(latestPractice)}
                      >
                        {latestPractice.status === 'SUBMITTED'
                          ? `错题练习 ${latestPractice.correctCount ?? 0} / ${latestPractice.questionCount} 题正确 · 查看结果`
                          : `错题练习进行中 · ${latestPractice.questionCount} 题 · 点击继续`}
                      </button>
                    ) : null}
                    <div className="student-attempt-actions">
                      {href !== null ? (
                        <Button
                          type="primary"
                          className="student-attempt-action"
                          onClick={() => window.open(href, '_blank', 'noopener,noreferrer')}
                        >
                          {item.actionText}
                          {' ↗'}
                        </Button>
                      ) : (
                        <Button className="student-attempt-action" disabled>
                          {item.actionText}
                        </Button>
                      )}
                      {redo ? (
                        <Button
                          className="student-attempt-action"
                          disabled={!redo.canStart}
                          loading={redoStartingAttemptId === item.attemptId}
                          title={
                            redo.canStart
                              ? '不计时重做本次套卷的错题'
                              : (redo.blockedReason ?? undefined)
                          }
                          onClick={() => {
                            if (item.attemptId === null) return;
                            void startRedoWrongQuestions(item.attemptId);
                          }}
                        >
                          重做错题
                        </Button>
                      ) : null}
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
