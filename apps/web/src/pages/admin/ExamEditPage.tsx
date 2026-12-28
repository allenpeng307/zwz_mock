import {
  DeleteOutlined,
  DownOutlined,
  PlusOutlined,
  SaveOutlined,
  CheckCircleOutlined,
  ArrowDownOutlined,
  ArrowUpOutlined,
} from '@ant-design/icons';
import {
  ExamIssueSchema,
  QUESTION_STATUSES,
  type AttemptListItem,
  type BankExamDetail,
  type BankExamSummary,
  type ClassGroup,
  type ExamDetail,
  type ExamDraft,
  type ExamIssue,
  type ExamModuleDraft,
  type QuestionListItem,
  type QuestionListQuery,
  type QuestionListResponse,
  type SourceExamDetail,
  type SourceExamSummary,
} from '@satmock/contracts';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Empty,
  Input,
  InputNumber,
  Modal,
  Pagination,
  Radio,
  Select,
  Space,
  Spin,
  Switch,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { z } from 'zod';
import { ExamCodeTag } from '../../components/ExamCodeTag';
import { QuestionInlineDetail } from '../../components/QuestionInlineDetail';
import { ApiError, api } from '../../lib/apiClient';
import {
  ATTEMPT_STATUS_COLORS,
  ATTEMPT_STATUS_LABELS,
  EXAM_STATUS_LABELS,
  QUESTION_STATUS_COLORS,
  QUESTION_STATUS_LABELS,
  formatDateTime,
  formatDuration,
  formatDurationMs,
  formatPercent,
} from '../../lib/labels';
import { reportApiError } from '../../lib/report-error';
import { useTaxonomy } from '../../lib/use-taxonomy';

function extractIssues(details: unknown): ExamIssue[] {
  const holder = details as { issues?: unknown } | null;
  const parsed = z.array(ExamIssueSchema).safeParse(holder?.issues);
  return parsed.success ? parsed.data : [];
}

function findModule(draft: ExamDraft, moduleKey: string): ExamModuleDraft | null {
  for (const section of draft.sections) {
    const module = section.modules.find((item) => item.moduleKey === moduleKey);
    if (module) return module;
  }
  return null;
}

function flattenModules(draft: ExamDraft): ExamModuleDraft[] {
  return draft.sections.flatMap((section) => section.modules);
}

export function ExamEditPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const taxonomy = useTaxonomy();
  const [detail, setDetail] = useState<ExamDetail | null>(null);
  const [draft, setDraft] = useState<ExamDraft | null>(null);
  const [issues, setIssues] = useState<ExamIssue[]>([]);
  const [activeModuleKey, setActiveModuleKey] = useState<string | null>(null);
  const [attempts, setAttempts] = useState<AttemptListItem[]>([]);
  const [rosterText, setRosterText] = useState('');
  const [importing, setImporting] = useState(false);
  const [allClasses, setAllClasses] = useState<ClassGroup[]>([]);
  const [selectedClassIds, setSelectedClassIds] = useState<string[]>([]);
  const [savingClasses, setSavingClasses] = useState(false);
  const [removingRosterId, setRemovingRosterId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [marking, setMarking] = useState(false);
  const [publishing, setPublishing] = useState(false);

  // 题池：服务端筛选 + 分页，已选题目信息单独缓存
  const [poolQuery, setPoolQuery] = useState<QuestionListQuery>({ page: 1, pageSize: 10 });
  const [poolData, setPoolData] = useState<QuestionListResponse | null>(null);
  const [poolLoading, setPoolLoading] = useState(false);
  const [expandedPoolIds, setExpandedPoolIds] = useState<Set<string>>(new Set());
  const [questionCache, setQuestionCache] = useState<Record<string, QuestionListItem>>({});
  const cacheRequested = useRef<Set<string>>(new Set());

  // 添加 Module 弹窗：空白新建、套用系统组卷的 Module、或套用真题 Module
  const [addTarget, setAddTarget] = useState<string | null>(null);
  const [addMode, setAddMode] = useState<'blank' | 'copy' | 'source'>('blank');
  const [bankPapers, setBankPapers] = useState<BankExamSummary[]>([]);
  const [bankKeyword, setBankKeyword] = useState('');
  const [bankLoading, setBankLoading] = useState(false);
  const [pickedPaperId, setPickedPaperId] = useState<string | null>(null);
  const [pickedPaper, setPickedPaper] = useState<BankExamDetail | null>(null);
  const [pickedModuleId, setPickedModuleId] = useState<string | null>(null);
  const [sourcePapers, setSourcePapers] = useState<SourceExamSummary[]>([]);
  const [sourceKeyword, setSourceKeyword] = useState('');
  const [sourceLoading, setSourceLoading] = useState(false);
  const [pickedSourceExamId, setPickedSourceExamId] = useState<string | null>(null);
  const [pickedSourceExam, setPickedSourceExam] = useState<SourceExamDetail | null>(null);
  const [pickedSourceModuleId, setPickedSourceModuleId] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    setLoading(true);
    api
      .getExam(id)
      .then((examDetail) => {
        if (cancelled) return;
        setDetail(examDetail);
        setDraft(examDetail.draft);
        setIssues(examDetail.issues);
        setSelectedClassIds(examDetail.classes.map((item) => item.id));
        setActiveModuleKey(examDetail.draft.sections[0]?.modules[0]?.moduleKey ?? null);
      })
      .catch((error: unknown) => {
        reportApiError(error, '加载套题失败');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [id]);

  useEffect(() => {
    let cancelled = false;
    api
      .listClasses()
      .then((response) => {
        if (!cancelled) setAllClasses(response.items);
      })
      .catch((error: unknown) => reportApiError(error, '加载班级列表失败'));
    return () => {
      cancelled = true;
    };
  }, []);

  const mergeQuestions = useCallback((items: QuestionListItem[]) => {
    setQuestionCache((current) => {
      const next = { ...current };
      for (const item of items) next[item.id] = item;
      return next;
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    setPoolLoading(true);
    api
      .listQuestions(poolQuery)
      .then((response) => {
        if (cancelled) return;
        setPoolData(response);
        mergeQuestions(response.items);
      })
      .catch((error: unknown) => reportApiError(error, '加载题池失败'))
      .finally(() => {
        if (!cancelled) setPoolLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [poolQuery, mergeQuestions]);

  useEffect(() => {
    if (addTarget === null || addMode !== 'copy') return;
    let cancelled = false;
    setBankLoading(true);
    api
      .listBank({ keyword: bankKeyword.trim() || undefined })
      .then((response) => {
        if (!cancelled) setBankPapers(response.items);
      })
      .catch((error: unknown) => reportApiError(error, '加载题库试卷失败'))
      .finally(() => {
        if (!cancelled) setBankLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [addTarget, addMode, bankKeyword]);

  useEffect(() => {
    if (addTarget === null || addMode !== 'source') return;
    let cancelled = false;
    setSourceLoading(true);
    api
      .listSourceBank()
      .then((response) => {
        if (!cancelled) setSourcePapers(response.items);
      })
      .catch((error: unknown) => reportApiError(error, '加载真题卷失败'))
      .finally(() => {
        if (!cancelled) setSourceLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [addTarget, addMode]);

  const loadAttempts = useCallback(async () => {
    if (!id) return;
    try {
      const response = await api.listExamAttempts(id);
      setAttempts(response.items);
    } catch (error) {
      reportApiError(error, '加载答卷失败');
    }
  }, [id]);

  useEffect(() => {
    if (!id || detail?.status !== 'READY') return;
    void loadAttempts();
  }, [id, detail?.status, loadAttempts]);

  const isReady = detail?.status === 'READY';
  const isArchived = detail !== null && detail.archivedAt !== null;
  const isLocked = isReady || isArchived;
  const activeModule = draft && activeModuleKey ? findModule(draft, activeModuleKey) : null;
  const selectedIds = activeModule?.questionIds ?? [];
  const selectedKey = selectedIds.join(',');

  // 已选题目可能不在当前题池页，按 id 补齐展示信息
  useEffect(() => {
    const missing = selectedIds.filter(
      (questionId) => !questionCache[questionId] && !cacheRequested.current.has(questionId)
    );
    if (missing.length === 0) return;
    for (const questionId of missing) cacheRequested.current.add(questionId);
    const chunks: string[][] = [];
    for (let index = 0; index < missing.length; index += 100) {
      chunks.push(missing.slice(index, index + 100));
    }
    void Promise.all(
      chunks.map((ids) => api.listQuestions({ ids: ids.join(','), page: 1, pageSize: 100 }))
    )
      .then((responses) => mergeQuestions(responses.flatMap((response) => response.items)))
      .catch((error: unknown) => reportApiError(error, '加载已选题目失败'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey, mergeQuestions]);

  const updateDraft = (updater: (current: ExamDraft) => ExamDraft) => {
    setDraft((current) => (current ? updater(current) : current));
  };

  const updateModule = (moduleKey: string, patch: Partial<ExamModuleDraft>) => {
    updateDraft((current) => ({
      ...current,
      sections: current.sections.map((section) => ({
        ...section,
        modules: section.modules.map((module) =>
          module.moduleKey === moduleKey ? { ...module, ...patch } : module
        ),
      })),
    }));
  };

  const createModule = (
    sectionKey: string,
    template?: Omit<ExamModuleDraft, 'moduleKey'>
  ) => {
    const moduleKey = `new-${Date.now()}`;
    updateDraft((current) => ({
      ...current,
      sections: current.sections.map((section) =>
        section.sectionKey === sectionKey
          ? {
              ...section,
              modules: [
                ...section.modules,
                template
                  ? { ...template, moduleKey }
                  : {
                      moduleKey,
                      title: `Module ${section.modules.length + 1}`,
                      durationSec: 0,
                      allowReview: true,
                      timed: true,
                      questionIds: [],
                    },
              ],
            }
          : section
      ),
    }));
    setActiveModuleKey(moduleKey);
  };

  const openAddModule = (sectionKey: string) => {
    setAddTarget(sectionKey);
    setAddMode('blank');
    setPickedPaperId(null);
    setPickedPaper(null);
    setPickedModuleId(null);
    setPickedSourceExamId(null);
    setPickedSourceExam(null);
    setPickedSourceModuleId(null);
  };

  const pickPaper = (examId: string) => {
    setPickedPaperId(examId);
    setPickedModuleId(null);
    setPickedPaper(null);
    api
      .getBankDetail(examId)
      .then(setPickedPaper)
      .catch((error: unknown) => reportApiError(error, '加载试卷模块失败'));
  };

  const pickSourceExam = (sourceExamId: string) => {
    setPickedSourceExamId(sourceExamId);
    setPickedSourceModuleId(null);
    setPickedSourceExam(null);
    api
      .getSourceBankDetail(sourceExamId)
      .then(setPickedSourceExam)
      .catch((error: unknown) => reportApiError(error, '加载真题 module 失败'));
  };

  const confirmAddModule = () => {
    if (addTarget === null) return;
    if (addMode === 'blank') {
      createModule(addTarget);
      setAddTarget(null);
      return;
    }
    if (addMode === 'source') {
      const module = pickedSourceExam?.modules.find(
        (item) => item.sourceModuleId === pickedSourceModuleId
      );
      if (!module) {
        message.warning('请先选择要套用的真题 Module');
        return;
      }
      createModule(addTarget, {
        title: module.title,
        durationSec: 0,
        allowReview: true,
        // 真题 module 不提供时长，套用后按不计时练习处理，避免默认时长把学生卡住
        timed: false,
        questionIds: module.questions.map((question) => question.questionId),
      });
      setAddTarget(null);
      return;
    }
    const module = pickedPaper?.modules.find((item) => item.moduleId === pickedModuleId);
    if (!module) {
      message.warning('请先选择要套用的 Module');
      return;
    }
    createModule(addTarget, {
      title: module.title,
      durationSec: module.timed ? module.durationSec : 0,
      allowReview: module.allowReview,
      timed: module.timed,
      questionIds: module.questions.slice(0, 80).map((question) => question.questionId),
    });
    setAddTarget(null);
  };

  const moveSelected = (questionId: string, offset: number) => {
    if (!activeModule) return;
    const list = [...activeModule.questionIds];
    const index = list.indexOf(questionId);
    const target = index + offset;
    if (index < 0 || target < 0 || target >= list.length) return;
    list.splice(index, 1);
    list.splice(target, 0, questionId);
    updateModule(activeModule.moduleKey, { questionIds: list });
  };

  const removeSelected = (questionId: string) => {
    if (!activeModule) return;
    updateModule(activeModule.moduleKey, {
      questionIds: activeModule.questionIds.filter((item) => item !== questionId),
    });
  };

  const togglePoolQuestion = (questionId: string, checked: boolean) => {
    if (!activeModule) return;
    updateModule(activeModule.moduleKey, {
      questionIds: checked
        ? [...activeModule.questionIds, questionId]
        : activeModule.questionIds.filter((item) => item !== questionId),
    });
  };

  const togglePoolPage = (checked: boolean) => {
    if (!activeModule) return;
    const pageIds = (poolData?.items ?? []).map((question) => question.id);
    if (pageIds.length === 0) return;
    const pageIdSet = new Set(pageIds);
    updateModule(activeModule.moduleKey, {
      questionIds: checked
        ? [
            ...activeModule.questionIds,
            ...pageIds.filter((questionId) => !activeModule.questionIds.includes(questionId)),
          ]
        : activeModule.questionIds.filter((questionId) => !pageIdSet.has(questionId)),
    });
  };

  const removeModule = (moduleKey: string) => {
    updateDraft((current) => ({
      ...current,
      sections: current.sections.map((section) => ({
        ...section,
        modules: section.modules.filter((module) => module.moduleKey !== moduleKey),
      })),
    }));
    if (activeModuleKey === moduleKey) {
      const remaining = draft ? flattenModules(draft).filter((module) => module.moduleKey !== moduleKey) : [];
      setActiveModuleKey(remaining[0]?.moduleKey ?? null);
    }
  };

  const saveDraft = async (): Promise<ExamDetail | null> => {
    if (!id || !draft) return null;
    const activeIndex = flattenModules(draft).findIndex((module) => module.moduleKey === activeModuleKey);
    setSaving(true);
    try {
      const updated = await api.saveExam(id, draft);
      setDetail(updated);
      setDraft(updated.draft);
      setIssues(updated.issues);
      const flattened = flattenModules(updated.draft);
      setActiveModuleKey(flattened[activeIndex]?.moduleKey ?? flattened[0]?.moduleKey ?? null);
      return updated;
    } catch (error) {
      reportApiError(error, '保存失败');
      return null;
    } finally {
      setSaving(false);
    }
  };

  const markReady = async () => {
    if (!id) return;
    const saved = await saveDraft();
    if (!saved) return;

    setMarking(true);
    try {
      const updated = await api.readyExam(id);
      setDetail(updated);
      setDraft(updated.draft);
      setIssues(updated.issues);
      message.success('套题已就绪');
    } catch (error) {
      if (error instanceof ApiError) {
        const nextIssues = extractIssues(error.details);
        if (nextIssues.length > 0) setIssues(nextIssues);
      }
      reportApiError(error, '置为就绪失败');
    } finally {
      setMarking(false);
    }
  };

  const updateReportSettings = async (
    patch: Partial<Pick<ExamDetail, 'showResult' | 'showCorrectAnswer' | 'showExplanation'>>
  ) => {
    if (!id || !detail) return;
    const next = {
      showResult: detail.showResult,
      showCorrectAnswer: detail.showCorrectAnswer,
      showExplanation: detail.showExplanation,
      ...patch,
    };
    // 展示正确答案依赖展示成绩：开启答案时同步开启成绩，关闭成绩时同步关闭答案
    if (patch.showCorrectAnswer === true) next.showResult = true;
    if (patch.showResult === false) next.showCorrectAnswer = false;
    try {
      const updated = await api.updateExamReportSettings(id, next);
      setDetail(updated);
    } catch (error) {
      reportApiError(error, '更新报告展示开关失败');
    }
  };

  const publishReport = async () => {
    if (!id) return;
    setPublishing(true);
    try {
      setDetail(await api.publishExamReport(id));
      message.success('报告已发布');
    } catch (error) {
      reportApiError(error, '发布报告失败');
    } finally {
      setPublishing(false);
    }
  };

  const importRoster = async () => {
    if (!id || !detail) return;
    const usernames = rosterText
      .split(/[\s,，;；]+/)
      .map((name) => name.trim())
      .filter((name) => name.length > 0);
    if (usernames.length === 0) {
      message.warning('请填写学生用户名');
      return;
    }
    setImporting(true);
    try {
      const result = await api.importRoster(id, usernames);
      message.success(`成功 ${result.added} 条，跳过 ${result.skipped} 条`);
      if (result.notFound.length > 0) {
        message.warning(`未找到学生：${result.notFound.join('、')}`);
      }
      setRosterText('');
      setDetail(await api.getExam(id));
      await loadAttempts();
    } catch (error) {
      reportApiError(error, '导入名单失败');
    } finally {
      setImporting(false);
    }
  };

  const removeRosterStudent = async (studentId: string) => {
    if (!id) return;
    setRemovingRosterId(studentId);
    try {
      const updated = await api.removeRosterStudent(id, studentId);
      setDetail(updated);
      message.success('已移出应考名单');
      await loadAttempts();
    } catch (error) {
      if (error instanceof ApiError) message.error(error.message);
      else reportApiError(error, '移出学生失败');
    } finally {
      setRemovingRosterId(null);
    }
  };

  const saveExamClasses = async () => {
    if (!id) return;
    setSavingClasses(true);
    try {
      const updated = await api.setExamClasses(id, selectedClassIds);
      setDetail(updated);
      message.success('应考班级已保存');
      await loadAttempts();
    } catch (error) {
      if (error instanceof ApiError) message.error(error.message);
      else reportApiError(error, '保存应考班级失败');
    } finally {
      setSavingClasses(false);
    }
  };

  const attemptColumns: ColumnsType<AttemptListItem> = [
    {
      title: '学生',
      render: (_, record) => (
        <Space direction="vertical" size={0}>
          <span>{record.displayName}</span>
          <Typography.Text type="secondary">{record.username}</Typography.Text>
        </Space>
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 100,
      render: (status: string) => (
        <Tag color={ATTEMPT_STATUS_COLORS[status]}>
          {ATTEMPT_STATUS_LABELS[status] ?? status}
        </Tag>
      ),
    },
    {
      title: '得分',
      width: 100,
      render: (_, record) =>
        record.rawScore === null ? '—' : `${record.rawScore} / ${record.maxScore ?? '—'}`,
    },
    {
      title: '错题分析',
      width: 110,
      render: (_, record) =>
        record.status === 'SUBMITTED' || record.status === 'REVIEWED'
          ? `${record.analyzedWrongQuestionCount}/${record.wrongQuestionCount}`
          : '未交卷',
    },
    {
      title: '开考时间',
      dataIndex: 'startedAt',
      width: 180,
      render: (value: string | null) => (value ? formatDateTime(value) : '—'),
    },
    {
      title: '交卷时间',
      dataIndex: 'submittedAt',
      width: 180,
      render: (value: string | null) => (value ? formatDateTime(value) : '—'),
    },
    {
      title: '操作',
      width: 110,
      render: (_, record) =>
        record.attemptId ? (
          <Button
            size="small"
            onClick={() => window.open(`/admin/attempts/${record.attemptId}/review`, '_blank', 'noopener')}
          >
            查看答卷
          </Button>
        ) : (
          '—'
        ),
    },
  ];

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <Spin />
      </div>
    );
  }

  if (!draft || !detail) {
    return <Empty description="套题不存在" />;
  }

  const errorIssues = issues.filter((issue) => issue.level === 'error');
  const warningIssues = issues.filter((issue) => issue.level === 'warning');
  const poolItems = poolData?.items ?? [];
  const selectedOnPage = activeModule
    ? poolItems.filter((question) => activeModule.questionIds.includes(question.id)).length
    : 0;
  const allPageSelected = poolItems.length > 0 && selectedOnPage === poolItems.length;
  const somePageSelected = selectedOnPage > 0 && !allPageSelected;

  const rosterEditor = (
    <div>
      <Typography.Text type="secondary">应考名单</Typography.Text>
      <Space.Compact className="mt-1 w-full">
        <Input
          value={rosterText}
          disabled={isArchived}
          onChange={(event) => setRosterText(event.target.value)}
          placeholder="输入学生用户名，多个用空格、逗号或换行分隔"
        />
        <Button loading={importing} disabled={isArchived} onClick={() => void importRoster()}>
          导入名单
        </Button>
      </Space.Compact>
      {detail.rosterStudents.length > 0 ? (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-slate-500">单独加入：</span>
          {detail.rosterStudents.map((student) => (
            <Tag
              key={student.studentId}
              className="m-0"
              closable={!isArchived && removingRosterId !== student.studentId}
              onClose={(event) => {
                event.preventDefault();
                void removeRosterStudent(student.studentId);
              }}
            >
              {student.displayName}（{student.username}）
            </Tag>
          ))}
        </div>
      ) : null}
      <div className="mt-3">
        <Typography.Text type="secondary">或按班级加入</Typography.Text>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <Select
            mode="multiple"
            allowClear
            disabled={isArchived}
            className="min-w-[320px] flex-1"
            placeholder="选择班级，班级里的学生都可以凭短码进入"
            value={selectedClassIds}
            onChange={setSelectedClassIds}
            options={allClasses.map((item) => ({
              value: item.id,
              label: `${item.name}（${item.memberCount} 人）`,
            }))}
            notFoundContent="还没有班级，请先到「班级」页创建"
          />
          <Button
            loading={savingClasses}
            disabled={isArchived}
            onClick={() => void saveExamClasses()}
          >
            保存班级
          </Button>
        </div>
        <Typography.Text type="secondary" className="text-xs">
          班级成员变动即时生效；学生一旦开考，即使之后被移出班级也能继续作答并查看结果。
        </Typography.Text>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      {isArchived ? (
        <Alert
          type="warning"
          showIcon
          message="这套题已归档"
          description="已归档的套题不出现在默认列表，短码不再接受新的入场。需要在套题列表打开「显示已归档」才能找到它，恢复后才能继续修改或导入名单。"
        />
      ) : null}

      {isReady ? (
        <Card
          title={
            <Space>
              <Typography.Text strong>考试入口</Typography.Text>
              <ExamCodeTag code={detail.code} emptyText="未生成短码" />
            </Space>
          }
          extra={
            <Typography.Text type="secondary">
              应考 {detail.rosterCount} 人 / 已交卷 {detail.submittedCount} 人
            </Typography.Text>
          }
        >
          <Space direction="vertical" size={16} className="w-full">
            <Space size={16} wrap>
              <Typography.Text type="secondary">
                {detail.reportPublishedAt
                  ? `报告已发布于 ${formatDateTime(detail.reportPublishedAt)}`
                  : '报告尚未发布'}
              </Typography.Text>
              <Button
                type="primary"
                loading={publishing}
                disabled={detail.reportPublishedAt !== null || isArchived}
                onClick={() => void publishReport()}
              >
                {detail.reportPublishedAt ? '已发布' : '发布报告'}
              </Button>
            </Space>

            <Space size={32} wrap>
              <Space>
                <Switch
                  checked={detail.showResult}
                  disabled={isArchived}
                  onChange={(checked) => void updateReportSettings({ showResult: checked })}
                />
                <Typography.Text>展示成绩</Typography.Text>
              </Space>
              <Space>
                <Switch
                  checked={detail.showCorrectAnswer}
                  disabled={isArchived}
                  onChange={(checked) => void updateReportSettings({ showCorrectAnswer: checked })}
                />
                <Typography.Text>展示正确答案</Typography.Text>
              </Space>
              <Space>
                <Switch
                  checked={detail.showExplanation}
                  disabled={isArchived}
                  onChange={(checked) => void updateReportSettings({ showExplanation: checked })}
                />
                <Typography.Text>展示解析</Typography.Text>
              </Space>
            </Space>

            {rosterEditor}

            <Table<AttemptListItem>
              rowKey="studentId"
              size="small"
              columns={attemptColumns}
              dataSource={attempts}
              pagination={false}
            />
          </Space>
        </Card>
      ) : null}

      <Card
        title={
          <Space>
            <Typography.Text strong>套题编辑</Typography.Text>
            <Tag color={isReady ? 'green' : 'default'}>{EXAM_STATUS_LABELS[detail.status]}</Tag>
            {isArchived ? <Tag color="orange">已归档</Tag> : null}
          </Space>
        }
        extra={
          <Space>
            <Button onClick={() => navigate('/admin/exams')}>返回列表</Button>
            <Button
              icon={<SaveOutlined />}
              loading={saving}
              disabled={isLocked}
              onClick={() => void saveDraft()}
            >
              保存草稿
            </Button>
            <Button
              type="primary"
              icon={<CheckCircleOutlined />}
              loading={marking}
              disabled={isLocked}
              onClick={() => void markReady()}
            >
              置为就绪
            </Button>
          </Space>
        }
      >
        <Space direction="vertical" className="w-full" size="middle">
          <div>
            <Typography.Text type="secondary">标题</Typography.Text>
            <Input
              value={draft.title}
              disabled={isLocked}
              onChange={(event) => updateDraft((current) => ({ ...current, title: event.target.value }))}
            />
          </div>

          <div>
            <Typography.Text type="secondary">来源</Typography.Text>
            <Input
              value={draft.sourceLabel ?? ''}
              placeholder="题库左侧来源树的分组标签，如 高阶模拟题库 A"
              disabled={isLocked}
              onChange={(event) =>
                updateDraft((current) => ({
                  ...current,
                  sourceLabel: event.target.value.trim().length > 0 ? event.target.value : undefined,
                }))
              }
            />
          </div>

          {!isReady ? rosterEditor : null}

          <div className="rounded border border-slate-200 p-3">
            <Checkbox
              checked={draft.pauseOnExit}
              disabled={isLocked}
              onChange={(event) =>
                updateDraft((current) => ({ ...current, pauseOnExit: event.target.checked }))
              }
            >
              退出登录或关闭界面时暂停计时
            </Checkbox>
            <div className="mt-1 text-xs text-slate-500">
              {draft.pauseOnExit
                ? '默认开启：离开期间倒计时暂停，回来后从剩余时间继续。'
                : '严格计时模式：离开期间倒计时继续。'}
            </div>
          </div>

          {isReady ? (
            <Alert type="success" showIcon message="套题已就绪，内容只读。如需修改请新建套题。" />
          ) : null}

          {errorIssues.length > 0 || warningIssues.length > 0 ? (
            <Alert
              type={errorIssues.length > 0 ? 'error' : 'warning'}
              showIcon
              message={errorIssues.length > 0 ? '存在阻断问题' : '存在提醒项'}
              description={
                <ul className="m-0 pl-5">
                  {[...errorIssues, ...warningIssues].map((issue, index) => (
                    <li key={`${issue.message}-${index}`}>
                      {issue.level === 'error' ? '错误' : '提醒'}：{issue.message}
                    </li>
                  ))}
                </ul>
              }
            />
          ) : null}

          {draft.sections.map((section) => (
            <Card
              key={section.sectionKey}
              type="inner"
              title={
                <Space>
                  <Input
                    value={section.title}
                    disabled={isLocked}
                    style={{ width: 240 }}
                    onChange={(event) =>
                      updateDraft((current) => ({
                        ...current,
                        sections: current.sections.map((item) =>
                          item.sectionKey === section.sectionKey
                            ? { ...item, title: event.target.value }
                            : item
                        ),
                      }))
                    }
                  />
                  <Typography.Text type="secondary">{section.modules.length} 个 Module</Typography.Text>
                </Space>
              }
              extra={
                <Button
                  icon={<PlusOutlined />}
                  disabled={isReady || section.modules.length >= 6}
                  onClick={() => openAddModule(section.sectionKey)}
                >
                  添加 Module
                </Button>
              }
            >
              {section.modules.length === 0 ? (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有 Module" />
              ) : (
                <div className="space-y-3">
                  {section.modules.map((module, index) => (
                    <div
                      key={module.moduleKey}
                      className={`rounded border p-3 ${
                        module.moduleKey === activeModuleKey ? 'border-blue-400 bg-blue-50' : 'border-slate-200'
                      }`}
                    >
                      <Space wrap>
                        <Typography.Text type="secondary">#{index + 1}</Typography.Text>
                        <Input
                          value={module.title}
                          disabled={isLocked}
                          style={{ width: 200 }}
                          onChange={(event) => updateModule(module.moduleKey, { title: event.target.value })}
                        />
                        <InputNumber
                          min={0}
                          max={180}
                          placeholder="未设置"
                          suffix="分钟"
                          disabled={isLocked || !module.timed}
                          value={module.durationSec === 0 ? null : Math.round(module.durationSec / 60)}
                          onChange={(value) =>
                            updateModule(module.moduleKey, {
                              durationSec: value === null ? 0 : Math.round(value * 60),
                            })
                          }
                        />
                        <Space size={4}>
                          <Typography.Text type="secondary">不计时练习</Typography.Text>
                          <Switch
                            checked={!module.timed}
                            disabled={isLocked}
                            onChange={(checked) =>
                              updateModule(module.moduleKey, {
                                timed: !checked,
                                durationSec: checked ? 0 : module.durationSec,
                              })
                            }
                          />
                        </Space>
                        <Space size={4}>
                          <Typography.Text type="secondary">允许回看</Typography.Text>
                          <Switch
                            checked={module.allowReview}
                            disabled={isLocked}
                            onChange={(checked) => updateModule(module.moduleKey, { allowReview: checked })}
                          />
                        </Space>
                        <Tag color={module.timed ? undefined : 'blue'}>
                          {module.timed ? `${module.questionIds.length} 题` : `不计时 · ${module.questionIds.length} 题`}
                        </Tag>
                        <Button size="small" disabled={isLocked} onClick={() => setActiveModuleKey(module.moduleKey)}>
                          {module.moduleKey === activeModuleKey ? '正在选题' : '选择题'}
                        </Button>
                        <Button
                          size="small"
                          danger
                          icon={<DeleteOutlined />}
                          disabled={isLocked}
                          onClick={() => removeModule(module.moduleKey)}
                        >
                          删除
                        </Button>
                      </Space>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          ))}
        </Space>
      </Card>

      <Card
        title={activeModule ? `题池 · 正在为「${activeModule.title}」选题` : '题池'}
        extra={
          activeModule ? (
            <Typography.Text type="secondary">
              已选 {activeModule.questionIds.length} 题
            </Typography.Text>
          ) : null
        }
      >
        {activeModule ? (
          <div className="flex gap-4">
            <div className="flex min-w-0 flex-1 flex-col">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <Input.Search
                  allowClear
                  placeholder="搜索题号、所属试卷、阅读材料、题干、题型或知识点"
                  className="w-[32%] min-w-[12rem]"
                  onSearch={(value) => {
                    setPoolQuery((current) => ({
                      ...current,
                      keyword: value.trim() || undefined,
                      page: 1,
                    }));
                  }}
                />
                <Checkbox
                  checked={allPageSelected}
                  indeterminate={somePageSelected}
                  disabled={isReady || poolItems.length === 0}
                  onChange={(event) => togglePoolPage(event.target.checked)}
                >
                  全选本页
                </Checkbox>
                <Select
                  allowClear
                  showSearch
                  optionFilterProp="label"
                  placeholder="全部题型"
                  className="w-[20%] min-w-[9rem]"
                  value={poolQuery.questionType}
                  options={taxonomy.questionTypes.map((type) => ({
                    value: type,
                    label: type,
                  }))}
                  onChange={(questionType) =>
                    setPoolQuery((current) => ({
                      ...current,
                      questionType: questionType ?? undefined,
                      page: 1,
                    }))
                  }
                />
                <Select
                  allowClear
                  showSearch
                  optionFilterProp="label"
                  placeholder="全部知识点"
                  className="w-[22%] min-w-[10rem]"
                  value={poolQuery.knowledgePoint}
                  options={taxonomy.knowledgePoints.map((point) => ({
                    value: point,
                    label: point,
                  }))}
                  onChange={(knowledgePoint) =>
                    setPoolQuery((current) => ({
                      ...current,
                      knowledgePoint: knowledgePoint ?? undefined,
                      page: 1,
                    }))
                  }
                />
                <Select
                  allowClear
                  placeholder="全部状态"
                  className="w-[15%] min-w-[7rem]"
                  value={poolQuery.status}
                  options={QUESTION_STATUSES.map((status) => ({
                    value: status,
                    label: QUESTION_STATUS_LABELS[status],
                  }))}
                  onChange={(status) =>
                    setPoolQuery((current) => ({ ...current, status: status ?? undefined, page: 1 }))
                  }
                />
              </div>

              <Spin spinning={poolLoading}>
                <div className="max-h-[46vh] space-y-2 overflow-y-auto pr-1">
                  {poolItems.length === 0 ? (
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有符合条件的题目" />
                  ) : (
                    poolItems.map((question) => {
                      const selected = activeModule.questionIds.includes(question.id);
                      const poolExpanded = expandedPoolIds.has(question.id);
                      const accuracy = question.stat?.accuracy ?? null;
                      return (
                        <div
                          key={question.id}
                          className={`rounded-lg border transition ${
                            selected
                              ? 'border-blue-400 bg-blue-50'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                          }`}
                        >
                          <label className="flex cursor-pointer items-start gap-3 p-3">
                            <Checkbox
                              className="mt-0.5"
                              checked={selected}
                              disabled={isReady}
                              onChange={(event) =>
                                togglePoolQuestion(question.id, event.target.checked)
                              }
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <Tag color="geekblue" className="m-0">
                                  {question.questionNo}
                                </Tag>
                                {question.questionType && (
                                  <Tag color="blue" className="m-0">
                                    {question.questionType}
                                  </Tag>
                                )}
                                {question.knowledgePoint && (
                                  <Tag className="m-0">{question.knowledgePoint}</Tag>
                                )}
                                <Tag
                                  color={QUESTION_STATUS_COLORS[question.status]}
                                  className="m-0"
                                >
                                  {QUESTION_STATUS_LABELS[question.status]}
                                </Tag>
                                {question.hasPassage ? <Tag className="m-0">含材料</Tag> : null}
                                <span className="text-xs text-slate-500">
                                  正确率
                                  <span className="ml-1 font-medium text-slate-800">
                                    {formatPercent(accuracy)}
                                  </span>
                                </span>
                                <span className="text-xs text-slate-500">
                                  中位用时
                                  <span className="ml-1 font-medium text-slate-800">
                                    {formatDurationMs(question.stat?.medianTimeMs ?? null)}
                                  </span>
                                </span>
                              </div>
                              {!poolExpanded ? (
                                <div className="mt-1 truncate text-sm text-slate-700">
                                  {question.passagePreview || '（无阅读材料）'}
                                </div>
                              ) : null}
                              <div className="mt-1 truncate text-xs text-slate-400">
                                {question.sourceNote ?? question.id}
                              </div>
                            </div>
                            <Button
                              type="text"
                              size="small"
                              aria-label={poolExpanded ? '收起题目详情' : '展开题目详情'}
                              title={poolExpanded ? '收起' : '展开题目详情'}
                              onClick={(event) => {
                                event.preventDefault();
                                event.stopPropagation();
                                setExpandedPoolIds((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(question.id)) next.delete(question.id);
                                  else next.add(question.id);
                                  return next;
                                });
                              }}
                            >
                              <DownOutlined
                                className={`text-xs text-slate-500 transition-transform ${
                                  poolExpanded ? 'rotate-180' : ''
                                }`}
                              />
                            </Button>
                          </label>
                          {poolExpanded ? (
                            <div className="border-t border-slate-200 px-3 pb-3 pt-3">
                              <QuestionInlineDetail questionId={question.id} />
                            </div>
                          ) : null}
                        </div>
                      );
                    })
                  )}
                </div>
              </Spin>

              <div className="mt-3 flex justify-end">
                <Pagination
                  size="small"
                  current={poolData?.page ?? 1}
                  pageSize={poolData?.pageSize ?? 10}
                  total={poolData?.total ?? 0}
                  showSizeChanger
                  pageSizeOptions={[10, 20, 50]}
                  showTotal={(total) => `共 ${total} 题`}
                  onChange={(page, pageSize) =>
                    setPoolQuery((current) => ({ ...current, page, pageSize }))
                  }
                />
              </div>
            </div>

            <aside className="w-[30%] shrink-0">
              <div className="flex flex-col rounded-lg border border-slate-200 bg-white">
                <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2">
                  <span className="text-sm font-semibold text-slate-800">
                    已选 {activeModule.questionIds.length} 题
                  </span>
                  <Button
                    size="small"
                    disabled={isReady || activeModule.questionIds.length === 0}
                    onClick={() => updateModule(activeModule.moduleKey, { questionIds: [] })}
                  >
                    清空
                  </Button>
                </div>
                <div className="max-h-[46vh] space-y-1 overflow-y-auto p-2">
                  {activeModule.questionIds.length === 0 ? (
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="从左侧勾选题目" />
                  ) : (
                    activeModule.questionIds.map((questionId, index) => {
                      const question = questionCache[questionId];
                      return (
                        <div
                          key={questionId}
                          className="flex items-center gap-1 rounded border border-slate-200 px-2 py-1.5"
                        >
                          <span className="w-6 shrink-0 text-xs text-slate-400">{index + 1}</span>
                          <span className="min-w-0 flex-1 truncate text-xs text-slate-700">
                            {question ? `${question.questionNo} ${question.stemPreview}` : questionId}
                          </span>
                          <Button
                            size="small"
                            type="text"
                            icon={<ArrowUpOutlined />}
                            disabled={isReady || index === 0}
                            onClick={() => moveSelected(questionId, -1)}
                          />
                          <Button
                            size="small"
                            type="text"
                            icon={<ArrowDownOutlined />}
                            disabled={isReady || index === activeModule.questionIds.length - 1}
                            onClick={() => moveSelected(questionId, 1)}
                          />
                          <Button
                            size="small"
                            type="text"
                            danger
                            icon={<DeleteOutlined />}
                            disabled={isReady}
                            onClick={() => removeSelected(questionId)}
                          />
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </aside>
          </div>
        ) : (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="先创建一个 Module，再选题" />
        )}
      </Card>

      <Modal
        title="添加 Module"
        open={addTarget !== null}
        onCancel={() => setAddTarget(null)}
        onOk={confirmAddModule}
        okText="添加"
        cancelText="取消"
        width="72%"
      >
        <Radio.Group
          value={addMode}
          className="mb-4"
          onChange={(event) => setAddMode(event.target.value as 'blank' | 'copy' | 'source')}
        >
          <Radio.Button value="blank">空白 Module（逐题勾选）</Radio.Button>
          <Radio.Button value="copy">套用系统组卷的 Module</Radio.Button>
          <Radio.Button value="source">套用真题 Module</Radio.Button>
        </Radio.Group>

        {addMode === 'copy' ? (
          <div className="flex gap-4">
            <div className="w-[42%] shrink-0">
              <Input.Search
                allowClear
                placeholder="搜索题号、试卷、阅读材料、题干、题型或知识点"
                onSearch={(value) => setBankKeyword(value)}
              />
              <Spin spinning={bankLoading}>
                <div className="mt-2 h-[46vh] space-y-1 overflow-y-auto pr-1">
                  {bankPapers.length === 0 ? (
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有匹配的试卷" />
                  ) : (
                    bankPapers.map((paper) => (
                      <button
                        key={paper.examId}
                        type="button"
                        onClick={() => pickPaper(paper.examId)}
                        className={`w-full rounded border px-3 py-2 text-left transition ${
                          pickedPaperId === paper.examId
                            ? 'border-blue-400 bg-blue-50'
                            : 'border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div className="truncate text-sm text-slate-800">{paper.title}</div>
                        <div className="mt-1 truncate text-xs text-slate-500">
                          {paper.sourceLabel} · {paper.modules.length} 个 Module
                        </div>
                      </button>
                    ))
                  )}
                </div>
              </Spin>
            </div>
            <div className="min-w-0 flex-1">
              {pickedPaper === null ? (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description={pickedPaperId === null ? '先在左侧选择试卷' : '加载中'}
                />
              ) : (
                <div className="h-[46vh] space-y-2 overflow-y-auto pr-1">
                  {pickedPaper.modules.map((module) => (
                    <button
                      key={module.moduleId}
                      type="button"
                      onClick={() => setPickedModuleId(module.moduleId)}
                      className={`w-full rounded border px-3 py-2 text-left transition ${
                        pickedModuleId === module.moduleId
                          ? 'border-blue-400 bg-blue-50'
                          : 'border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium text-slate-800">{module.title}</span>
                        <Tag className="m-0">{module.questions.length} 题</Tag>
                        <Tag className="m-0">
                          {module.timed ? formatDuration(module.durationSec) : '不计时'}
                        </Tag>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : addMode === 'source' ? (
          <div className="flex gap-4">
            <div className="w-[42%] shrink-0">
              <Input.Search
                allowClear
                placeholder="搜索真题卷标题或考号"
                value={sourceKeyword}
                onChange={(event) => setSourceKeyword(event.target.value)}
              />
              <Spin spinning={sourceLoading}>
                <div className="mt-2 h-[46vh] space-y-1 overflow-y-auto pr-1">
                  {sourcePapers.length === 0 ? (
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有导入真题卷" />
                  ) : (
                    sourcePapers
                      .filter((paper) => {
                        const trimmed = sourceKeyword.trim().toLowerCase();
                        if (trimmed === '') return true;
                        return (
                          paper.title.toLowerCase().includes(trimmed) ||
                          paper.externalId.includes(trimmed) ||
                          (paper.series ?? '').toLowerCase().includes(trimmed)
                        );
                      })
                      .map((paper) => (
                        <button
                          key={paper.sourceExamId}
                          type="button"
                          onClick={() => pickSourceExam(paper.sourceExamId)}
                          className={`w-full rounded border px-3 py-2 text-left transition ${
                            pickedSourceExamId === paper.sourceExamId
                              ? 'border-blue-400 bg-blue-50'
                              : 'border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <div className="truncate text-sm text-slate-800">{paper.title}</div>
                          <div className="mt-1 truncate text-xs text-slate-500">
                            {paper.series ?? '未标注来源系列'} · 考号 {paper.externalId} ·{' '}
                            {paper.modules.length} 个真题 Module
                          </div>
                        </button>
                      ))
                  )}
                </div>
              </Spin>
            </div>
            <div className="min-w-0 flex-1">
              {pickedSourceExam === null ? (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description={pickedSourceExamId === null ? '先在左侧选择真题卷' : '加载中'}
                />
              ) : (
                <div className="h-[46vh] space-y-2 overflow-y-auto pr-1">
                  {pickedSourceExam.modules.map((module) => (
                    <button
                      key={module.sourceModuleId}
                      type="button"
                      onClick={() => setPickedSourceModuleId(module.sourceModuleId)}
                      className={`w-full rounded border px-3 py-2 text-left transition ${
                        pickedSourceModuleId === module.sourceModuleId
                          ? 'border-blue-400 bg-blue-50'
                          : 'border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium text-slate-800">{module.title}</span>
                        <Tag className="m-0">{module.subject}</Tag>
                        <Tag className="m-0">{module.questionCount} 题</Tag>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          <Typography.Text type="secondary">
            新建一个空 Module，随后在题池里逐题勾选。
          </Typography.Text>
        )}
      </Modal>
    </div>
  );
}
