import { DownOutlined, RightOutlined } from '@ant-design/icons';
import {
  type BankExamDetail,
  type BankExamSummary,
  type BankListResponse,
  type BankModuleDetail,
  type BankModuleSummary,
  type BankQuery,
  type BankQuestion,
  type ChoiceKey,
} from '@satmock/contracts';
import { Button, Checkbox, Drawer, Dropdown, Empty, Input, Popover, Select, Spin, Tag } from 'antd';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BankStatsRow } from '../../components/BankMetrics';
import { HtmlPreview } from '../../components/HtmlPreview';
import { api } from '../../lib/apiClient';
import {
  EXAM_STATUS_LABELS,
  QUESTION_STATUS_LABELS,
  difficultyLabel,
  formatDateTime,
  formatDurationMs,
  formatPercent,
} from '../../lib/labels';
import { reportApiError } from '../../lib/report-error';
import { useTaxonomy } from '../../lib/use-taxonomy';
import { QuestionFlatList } from './QuestionFlatList';
import { SourceBankView } from './SourceBankView';

// 难度档位，与服务端 questionLevel 归并结果一致
const DIFFICULTY_OPTIONS = [1, 2, 3, 4, 5];

const SORT_OPTIONS: { value: NonNullable<BankQuery['sortBy']>; label: string }[] = [
  { value: 'accuracy', label: '正确率' },
  { value: 'discrimination', label: '区分量' },
  { value: 'medianScore', label: '中位分' },
  { value: 'medianTime', label: '中位用时' },
  { value: 'updatedAt', label: '更新时间' },
];

type PaperBlock = {
  passageHtml: string | null;
  questions: BankQuestion[];
};

// 同一模块内连续共享同一份阅读材料的题合成一个「材料」块
function groupByPassage(questions: BankQuestion[]): PaperBlock[] {
  const blocks: PaperBlock[] = [];
  for (const question of questions) {
    const current = blocks[blocks.length - 1];
    if (
      question.passageHtml !== null &&
      current &&
      current.passageHtml === question.passageHtml
    ) {
      current.questions.push(question);
      continue;
    }
    blocks.push({ passageHtml: question.passageHtml, questions: [question] });
  }
  return blocks;
}

function ExpandArrow({ expanded }: { expanded: boolean }) {
  return (
    <DownOutlined
      className={`text-xs text-slate-400 transition-transform ${expanded ? '' : '-rotate-90'}`}
    />
  );
}

function SourceTree({
  sources,
  papers,
  selectedSources,
  selectedPaperIds,
  onToggleSource,
  onTogglePaper,
  onClearAll,
}: {
  sources: string[];
  papers: BankExamSummary[];
  selectedSources: string[];
  selectedPaperIds: string[];
  onToggleSource: (source: string, checked: boolean) => void;
  onTogglePaper: (examId: string, checked: boolean) => void;
  onClearAll: () => void;
}) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const nothingSelected = selectedSources.length === 0 && selectedPaperIds.length === 0;

  return (
    <div className="flex h-full flex-col rounded-lg border border-slate-200 bg-white">
      <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2">
        <span className="text-sm font-semibold text-slate-800">来源</span>
        {!nothingSelected && (
          <Button size="small" onClick={onClearAll}>
            重置
          </Button>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
        <label className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm text-slate-700 hover:bg-slate-50">
          <Checkbox
            checked={nothingSelected}
            onChange={() => {
              if (!nothingSelected) onClearAll();
            }}
          />
          <span>不限</span>
        </label>
        {sources.map((source) => {
          const isOpen = expanded.has(source);
          const children = papers.filter((paper) => paper.sourceLabel === source);
          return (
            <div key={source}>
              <div className="flex items-center gap-1 rounded px-1 py-1.5 hover:bg-slate-50">
                <button
                  type="button"
                  className="flex h-5 w-5 items-center justify-center text-slate-400"
                  onClick={() =>
                    setExpanded((prev) => {
                      const next = new Set(prev);
                      if (next.has(source)) next.delete(source);
                      else next.add(source);
                      return next;
                    })
                  }
                >
                  <ExpandArrow expanded={isOpen} />
                </button>
                <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-sm text-slate-700">
                  <Checkbox
                    checked={selectedSources.includes(source)}
                    onChange={(event) => onToggleSource(source, event.target.checked)}
                  />
                  <span className="truncate">{source}</span>
                </label>
              </div>
              {isOpen &&
                children.map((paper) => (
                  <label
                    key={paper.examId}
                    className="ml-7 flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm text-slate-600 hover:bg-slate-50"
                  >
                    <Checkbox
                      checked={selectedPaperIds.includes(paper.examId)}
                      onChange={(event) => onTogglePaper(paper.examId, event.target.checked)}
                    />
                    <span className="truncate">{paper.title}</span>
                  </label>
                ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function QuestionNode({
  question,
  onNavigate,
}: {
  question: BankQuestion;
  onNavigate: (questionId: string) => void;
}) {
  const stats = question.stats;
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold text-slate-800">题目 {question.orderIndex}</span>
        {question.status !== 'ACTIVE' && (
          <Tag>{QUESTION_STATUS_LABELS[question.status as keyof typeof QUESTION_STATUS_LABELS]}</Tag>
        )}
        {question.questionType && (
          <Tag color="blue" className="m-0">
            {question.questionType}
          </Tag>
        )}
        {question.knowledgePoint && <Tag className="m-0">{question.knowledgePoint}</Tag>}
        <Tag className="m-0">{difficultyLabel(question.difficulty)}</Tag>
        {question.sourceOrder !== null && (
          <Tag className="m-0">原题号 {question.sourceOrder}</Tag>
        )}
        <span className="inline-flex items-center gap-1 text-xs text-slate-500">
          正确率
          <span className="font-medium text-slate-800">{formatPercent(stats.accuracy)}</span>
        </span>
        <span className="inline-flex items-center gap-1 text-xs text-slate-500">
          中位用时
          <span className="font-medium text-slate-800">{formatDurationMs(stats.medianTimeMs)}</span>
        </span>
        <span className="inline-flex items-center gap-1 text-xs text-slate-500">
          区分量
          <span className="font-medium text-slate-800">
            {stats.discrimination === null ? '—' : String(stats.discrimination)}
          </span>
        </span>
        <Button
          size="small"
          className="ml-auto"
          onClick={() => onNavigate(question.questionId)}
        >
          编辑
        </Button>
      </div>
      {question.refStats && (
        <div className="mt-2">
          <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1 rounded bg-amber-50 px-2 py-1 text-xs text-amber-700">
            <span>外部统计</span>
            <span>
              正确率
              <span className="ml-1 font-medium">
                {formatPercent(
                  question.refStats.correctRate === null ? null : question.refStats.correctRate / 100
                )}
              </span>
            </span>
            <span>
              样本
              <span className="ml-1 font-medium">{question.refStats.sampleSize ?? '—'}</span>
            </span>
            <span>
              区分度
              <span className="ml-1 font-medium">{question.refStats.discrimination ?? '—'}</span>
            </span>
          </span>
        </div>
      )}
      <HtmlPreview html={question.stemHtml} className="mt-2" />
      <div className="mt-3 space-y-2">
        {question.choices.map((choice) => {
          const stat = question.choiceStats.find((item) => item.key === choice.key);
          return (
            <div
              key={choice.key}
              className={`flex items-start gap-2 rounded-md border px-3 py-2 ${
                stat?.isCorrect ? 'border-emerald-300 bg-emerald-50' : 'border-slate-200 bg-white'
              }`}
            >
              <span
                className={`mt-1.5 h-3 w-3 shrink-0 rounded-full border ${
                  stat?.isCorrect ? 'border-emerald-500 bg-emerald-500' : 'border-slate-400 bg-white'
                }`}
              />
              <span className="shrink-0 font-semibold text-slate-700">{choice.key}.</span>
              <div className="min-w-0 flex-1">
                <HtmlPreview html={choice.html} />
              </div>
              {stat && (
                <span className="shrink-0 text-xs text-slate-500">
                  {stat.percent}%（{stat.count}）
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function PassageBlock({
  block,
  onNavigate,
}: {
  block: PaperBlock;
  onNavigate: (questionId: string) => void;
}) {
  const [open, setOpen] = useState(true);
  return (
    <div className="space-y-3">
      {block.passageHtml !== null && (
        <div className="rounded-lg border border-slate-200 bg-slate-50">
          <button
            type="button"
            className="flex w-full items-center gap-2 px-4 py-2 text-left"
            onClick={() => setOpen((prev) => !prev)}
          >
            <span className="h-4 w-1 rounded bg-blue-500" />
            <span className="text-sm font-semibold text-slate-800">材料</span>
            <ExpandArrow expanded={open} />
          </button>
          {open && (
            <div className="px-4 pb-3">
              <HtmlPreview html={block.passageHtml} className="whitespace-pre-line" />
            </div>
          )}
        </div>
      )}
      {block.questions.map((question) => (
        <QuestionNode key={question.questionId} question={question} onNavigate={onNavigate} />
      ))}
    </div>
  );
}

function ModuleCard({
  module,
  sourceLabel,
  updatedAt,
  expanded,
  onToggle,
}: {
  module: BankModuleDetail;
  sourceLabel: string;
  updatedAt: string;
  expanded: boolean;
  onToggle: () => void;
}) {
  const navigate = useNavigate();
  const firstDomain = module.questions[0]?.skillDomain;
  const typeLabel =
    firstDomain === undefined
      ? null
      : firstDomain.startsWith('RW_')
        ? '读写'
        : firstDomain.startsWith('MATH_')
          ? '数学'
          : null;

  return (
    <div className="rounded-lg border border-slate-200 bg-white">
      <button
        type="button"
        className="flex w-full flex-wrap items-center gap-2 px-4 py-3 text-left"
        onClick={onToggle}
      >
        <span className="text-sm font-semibold text-slate-800">{module.title}</span>
        {typeLabel && <Tag className="m-0">{typeLabel}</Tag>}
        {module.difficultyLabel && <Tag className="m-0">{module.difficultyLabel}</Tag>}
        <ExpandArrow expanded={expanded} />
      </button>
      <div className="px-4 pb-1 text-xs text-slate-500">
        <span className="mr-4">来源: {sourceLabel}</span>
        <span>更新时间: {formatDateTime(updatedAt)}</span>
      </div>
      <div className="px-4 pb-3 pt-1">
        <BankStatsRow stats={module.stats} />
      </div>
      {expanded && (
        <div className="space-y-3 border-t border-slate-100 bg-slate-50/50 px-4 py-3">
          {module.questions.length === 0 ? (
            <Empty description="模块没有题目" image={Empty.PRESENTED_IMAGE_SIMPLE} />
          ) : (
            groupByPassage(module.questions).map((block, index) => (
              <PassageBlock
                key={block.passageHtml ?? `standalone-${index}`}
                block={block}
                onNavigate={(questionId) => navigate(`/admin/questions/${questionId}`)}
              />
            ))
          )}
        </div>
      )}
    </div>
  );
}

function PaperCard({
  paper,
  detail,
  expanded,
  expandedModules,
  onToggleExpand,
  onToggleModule,
}: {
  paper: BankExamSummary;
  detail: BankExamDetail | undefined;
  expanded: boolean;
  expandedModules: Set<string>;
  onToggleExpand: () => void;
  onToggleModule: (moduleId: string) => void;
}) {
  const navigate = useNavigate();
  return (
    <div className="rounded-lg border border-slate-200 bg-white">
      <div className="flex items-start gap-3 px-4 py-3">
        <button type="button" className="pt-1" onClick={onToggleExpand}>
          <ExpandArrow expanded={expanded} />
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-base font-semibold text-slate-800">{paper.title}</span>
            <Tag color={paper.status === 'READY' ? 'green' : 'default'} className="m-0">
              {EXAM_STATUS_LABELS[paper.status]}
            </Tag>
          </div>
          <div className="mt-2">
            <BankStatsRow stats={paper.stats} showParticipants={false} />
          </div>
        </div>
        <Button size="small" type="primary" onClick={() => navigate(`/admin/exams/${paper.examId}`)}>
          编辑
        </Button>
      </div>
      {expanded && (
        <div className="space-y-3 border-t border-slate-100 bg-slate-50/50 px-4 py-3">
          {detail === undefined ? (
            <div className="flex justify-center py-6">
              <Spin />
            </div>
          ) : (
            detail.modules.map((module) => (
              <ModuleCard
                key={module.moduleId}
                module={module}
                sourceLabel={detail.sourceLabel}
                updatedAt={detail.updatedAt}
                expanded={expandedModules.has(module.moduleId)}
                onToggle={() => onToggleModule(module.moduleId)}
              />
            ))
          )}
        </div>
      )}
    </div>
  );
}

function BankPaperView() {
  const taxonomy = useTaxonomy();
  const [query, setQuery] = useState<BankQuery>({});
  const [selectedSources, setSelectedSources] = useState<string[]>([]);
  const [selectedPaperIds, setSelectedPaperIds] = useState<string[]>([]);
  const [keywordInput, setKeywordInput] = useState('');
  const [data, setData] = useState<BankListResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [expandedExamId, setExpandedExamId] = useState<string | null>(null);
  const [detailCache, setDetailCache] = useState<Record<string, BankExamDetail>>({});
  const [expandedModules, setExpandedModules] = useState<Set<string>>(new Set());
  const [drawerOpen, setDrawerOpen] = useState(false);
  const inflight = useRef<Set<string>>(new Set());

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setData(await api.listBank(query));
    } catch (error) {
      reportApiError(error, '加载题库失败');
    } finally {
      setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const ensureDetail = useCallback((examId: string) => {
    if (detailCache[examId] !== undefined || inflight.current.has(examId)) return;
    inflight.current.add(examId);
    api
      .getBankDetail(examId)
      .then((detail) => setDetailCache((prev) => ({ ...prev, [examId]: detail })))
      .catch((error) => reportApiError(error, '加载试卷详情失败'))
      .finally(() => inflight.current.delete(examId));
  }, [detailCache]);

  const toggleExpand = (examId: string) => {
    setExpandedExamId((prev) => (prev === examId ? null : examId));
    if (expandedExamId !== examId) ensureDetail(examId);
  };

  const toggleModule = (moduleId: string) => {
    setExpandedModules((prev) => {
      const next = new Set(prev);
      if (next.has(moduleId)) next.delete(moduleId);
      else next.add(moduleId);
      return next;
    });
  };

  const toggleSource = (source: string, checked: boolean) => {
    setSelectedSources((prev) => {
      const next = checked ? [...prev, source] : prev.filter((item) => item !== source);
      setQuery((current) => ({
        ...current,
        sources: next.length > 0 ? next.join(',') : undefined,
      }));
      return next;
    });
  };

  const togglePaper = (examId: string, checked: boolean) => {
    setSelectedPaperIds((prev) =>
      checked ? [...prev, examId] : prev.filter((item) => item !== examId)
    );
  };

  const clearSelection = () => {
    setSelectedSources([]);
    setSelectedPaperIds([]);
    setQuery((current) => ({ ...current, sources: undefined }));
  };

  const resetQuery = () => {
    setSelectedSources([]);
    setSelectedPaperIds([]);
    setKeywordInput('');
    setQuery({});
  };

  const papers = (data?.items ?? []).filter(
    (paper) => selectedPaperIds.length === 0 || selectedPaperIds.includes(paper.examId)
  );

  const sortPopover = (
    <div className="w-48 space-y-1 p-2">
      {SORT_OPTIONS.map((option) => {
        const active = query.sortBy === option.value;
        return (
          <div key={option.value} className="flex items-center justify-between px-2 py-1">
            <span className={`text-sm ${active ? 'font-medium text-blue-600' : 'text-slate-600'}`}>
              {option.label}
            </span>
            <span className="flex gap-1">
              <Button
                type="text"
                size="small"
                onClick={() =>
                  setQuery((current) => ({
                    ...current,
                    sortBy: option.value,
                    sortOrder: 'asc',
                  }))
                }
              >
                ↑
              </Button>
              <Button
                type="text"
                size="small"
                onClick={() =>
                  setQuery((current) => ({
                    ...current,
                    sortBy: option.value,
                    sortOrder: 'desc',
                  }))
                }
              >
                ↓
              </Button>
            </span>
          </div>
        );
      })}
    </div>
  );

  const filterPopover = (
    <div className="w-56 space-y-2 p-2">
      <div className="text-xs text-slate-500">试卷状态</div>
      <Select
        allowClear
        className="w-full"
        placeholder="全部状态"
        value={query.status}
        options={Object.entries(EXAM_STATUS_LABELS).map(([value, label]) => ({ value, label }))}
        onChange={(status) => setQuery((current) => ({ ...current, status: status ?? undefined }))}
      />
    </div>
  );

  const typeMenu = {
    items: [
      { key: '__all__', label: '不限' },
      ...taxonomy.questionTypes.map((type) => ({ key: type, label: type })),
    ],
    onClick: ({ key }: { key: string }) =>
      setQuery((current) => ({
        ...current,
        questionType: key === '__all__' ? undefined : key,
      })),
  };

  const pointMenu = {
    items: [
      { key: '__all__', label: '不限' },
      ...taxonomy.knowledgePoints.map((point) => ({ key: point, label: point })),
    ],
    onClick: ({ key }: { key: string }) =>
      setQuery((current) => ({
        ...current,
        knowledgePoint: key === '__all__' ? undefined : key,
      })),
  };

  const difficultyMenu = {
    items: [
      { key: 'all', label: '不限' },
      ...DIFFICULTY_OPTIONS.map((level) => ({ key: String(level), label: difficultyLabel(level) })),
    ],
    onClick: ({ key }: { key: string }) =>
      setQuery((current) => ({
        ...current,
        difficulty: key === 'all' ? undefined : Number(key),
      })),
  };

  const triggerClass =
    'inline-flex cursor-pointer items-center gap-1 rounded border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-600 hover:border-slate-300';

  return (
    <div className="flex min-h-0 flex-1 gap-4">
      <aside className="w-[22%] shrink-0">
        <SourceTree
          sources={data?.sources ?? []}
          papers={data?.items ?? []}
          selectedSources={selectedSources}
          selectedPaperIds={selectedPaperIds}
          onToggleSource={toggleSource}
          onTogglePaper={togglePaper}
          onClearAll={clearSelection}
        />
      </aside>
      <section className="flex min-w-0 flex-1 flex-col">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Dropdown menu={typeMenu} trigger={['click']}>
            <span className={triggerClass}>
              <span className="max-w-[200px] truncate">
                题型{query.questionType ? `：${query.questionType}` : ''}
              </span>
              <DownOutlined className="text-xs text-slate-400" />
            </span>
          </Dropdown>
          <Dropdown menu={pointMenu} trigger={['click']}>
            <span className={triggerClass}>
              <span className="max-w-[200px] truncate">
                知识点{query.knowledgePoint ? `：${query.knowledgePoint}` : ''}
              </span>
              <DownOutlined className="text-xs text-slate-400" />
            </span>
          </Dropdown>
          <Dropdown menu={difficultyMenu} trigger={['click']}>
            <span className={triggerClass}>
              难度 <DownOutlined className="text-xs text-slate-400" />
            </span>
          </Dropdown>
          <Popover content={filterPopover} trigger="click" placement="bottomLeft">
            <span className={triggerClass}>
              筛选 <DownOutlined className="text-xs text-slate-400" />
            </span>
          </Popover>
          <Popover content={sortPopover} trigger="click" placement="bottomLeft">
            <span className={triggerClass}>
              排序 <DownOutlined className="text-xs text-slate-400" />
            </span>
          </Popover>
          <Button type="text" size="small" onClick={resetQuery}>
            重置
          </Button>
          <div className="ml-auto flex items-center gap-2">
            <Input.Search
              allowClear
              placeholder="搜索试卷、题干、题型或知识点"
              className="w-[40%] min-w-[10rem]"
              value={keywordInput}
              onChange={(event) => setKeywordInput(event.target.value)}
              onSearch={(value) =>
                setQuery((current) => ({ ...current, keyword: value.trim() || undefined }))
              }
            />
            <Button type="primary" onClick={() => setDrawerOpen(true)}>
              查看已选
            </Button>
          </div>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
          {loading ? (
            <div className="flex justify-center py-16">
              <Spin />
            </div>
          ) : papers.length === 0 ? (
            <Empty description="没有符合条件的试卷" />
          ) : (
            papers.map((paper) => (
              <PaperCard
                key={paper.examId}
                paper={paper}
                detail={detailCache[paper.examId]}
                expanded={expandedExamId === paper.examId}
                expandedModules={expandedModules}
                onToggleExpand={() => toggleExpand(paper.examId)}
                onToggleModule={toggleModule}
              />
            ))
          )}
        </div>
      </section>
      <Drawer
        title="查看已选"
        placement="right"
        width="32%"
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        extra={
          selectedPaperIds.length > 0 && (
            <Button size="small" onClick={() => setSelectedPaperIds([])}>
              清空
            </Button>
          )
        }
      >
        {selectedPaperIds.length === 0 ? (
          <Empty description="还没有勾选试卷" image={Empty.PRESENTED_IMAGE_SIMPLE} />
        ) : (
          <div className="space-y-2">
            {(data?.items ?? [])
              .filter((paper) => selectedPaperIds.includes(paper.examId))
              .map((paper) => (
                <div
                  key={paper.examId}
                  className="flex items-center justify-between rounded border border-slate-200 px-3 py-2"
                >
                  <span className="min-w-0 truncate text-sm text-slate-700">{paper.title}</span>
                  <Button
                    size="small"
                    onClick={() => togglePaper(paper.examId, false)}
                  >
                    移除
                  </Button>
                </div>
              ))}
          </div>
        )}
      </Drawer>
    </div>
  );
}

export function QuestionBankPage() {
  const navigate = useNavigate();
  const [tab, setTab] = useState<'source' | 'papers' | 'questions'>('source');

  const tabClass = (active: boolean) =>
    `rounded-full px-4 py-1.5 text-sm transition ${
      active ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'
    }`;

  return (
    <div className="flex h-[calc(100vh-7rem)] flex-col">
      <div className="mb-3 flex items-center gap-2">
        <div className="flex items-center gap-1 rounded-full border border-slate-200 bg-white p-1">
          <button type="button" className={tabClass(tab === 'source')} onClick={() => setTab('source')}>
            真题卷
          </button>
          <button type="button" className={tabClass(tab === 'papers')} onClick={() => setTab('papers')}>
            系统组卷
          </button>
          <button
            type="button"
            className={tabClass(tab === 'questions')}
            onClick={() => setTab('questions')}
          >
            按题目
          </button>
        </div>
        {tab !== 'questions' && (
          <Button className="ml-auto" onClick={() => navigate('/admin/questions/new')}>
            新建题目
          </Button>
        )}
      </div>
      {tab === 'source' ? (
        <SourceBankView />
      ) : tab === 'papers' ? (
        <BankPaperView />
      ) : (
        <QuestionFlatList />
      )}
    </div>
  );
}
