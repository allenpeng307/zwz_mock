import { DownOutlined } from '@ant-design/icons';
import {
  type BankModuleRefStats,
  type BankQuestion,
  type BankQuestionRefStats,
  type SourceBankListResponse,
  type SourceExamDetail,
  type SourceExamSummary,
  type SourceModuleDetail,
} from '@satmock/contracts';
import { Button, Checkbox, Empty, Input, Spin, Tag } from 'antd';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BankStatsRow } from '../../components/BankMetrics';
import { HtmlPreview } from '../../components/HtmlPreview';
import { api } from '../../lib/apiClient';
import {
  QUESTION_STATUS_LABELS,
  difficultyLabel,
  formatPercent,
} from '../../lib/labels';
import { reportApiError } from '../../lib/report-error';

type PaperBlock = {
  passageHtml: string | null;
  questions: BankQuestion[];
};

// 同一真题 module 内连续共享同一份阅读材料的题合成一个「材料」块
function groupByPassage(questions: BankQuestion[]): PaperBlock[] {
  const blocks: PaperBlock[] = [];
  for (const question of questions) {
    const current = blocks[blocks.length - 1];
    if (question.passageHtml !== null && current && current.passageHtml === question.passageHtml) {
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

function RefChip({ label, value }: { label: string; value: string }) {
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs text-slate-500">
      <span>{label}</span>
      <span className="font-medium text-slate-800">{value}</span>
    </span>
  );
}

function QuestionRefRow({ refStats }: { refStats: BankQuestionRefStats | null }) {
  if (refStats === null) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1 rounded bg-amber-50 px-2 py-1">
      <span className="text-xs text-amber-700">外部统计</span>
      <RefChip label="正确率" value={formatPercent(refStats.correctRate === null ? null : refStats.correctRate / 100)} />
      <RefChip
        label="样本"
        value={refStats.sampleSize === null ? '—' : String(refStats.sampleSize)}
      />
      <RefChip
        label="区分度"
        value={refStats.discrimination === null ? '—' : String(refStats.discrimination)}
      />
    </span>
  );
}

function ModuleRefRow({ refStats }: { refStats: BankModuleRefStats | null }) {
  if (refStats === null) return <span className="text-xs text-slate-400">无外部统计</span>;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1 rounded bg-amber-50 px-2 py-1">
      <span className="text-xs text-amber-700">外部统计</span>
      <RefChip label="正确率" value={formatPercent(refStats.correctRate === null ? null : refStats.correctRate / 100)} />
      <RefChip
        label="中位分"
        value={refStats.medianScore === null ? '—' : String(refStats.medianScore)}
      />
      <RefChip
        label="区分度"
        value={refStats.discrimination === null ? '—' : String(refStats.discrimination)}
      />
      <RefChip label="难度等级" value={refStats.level === null ? '—' : difficultyLabel(refStats.level)} />
    </span>
  );
}

function SourceQuestionNode({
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
        <span className="text-sm font-semibold text-slate-800">题 {question.orderIndex}</span>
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
        <span className="inline-flex items-center gap-1 text-xs text-slate-500">
          我们的正确率
          <span className="font-medium text-slate-800">{formatPercent(stats.accuracy)}</span>
          <span className="text-slate-400">（{stats.participants} 份答卷）</span>
        </span>
        <Button size="small" className="ml-auto" onClick={() => onNavigate(question.questionId)}>
          编辑
        </Button>
      </div>
      <div className="mt-2">
        <QuestionRefRow refStats={question.refStats} />
      </div>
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

function SourcePassageBlock({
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
        <SourceQuestionNode key={question.questionId} question={question} onNavigate={onNavigate} />
      ))}
    </div>
  );
}

function SourceModuleCard({
  module,
  expanded,
  onToggle,
}: {
  module: SourceModuleDetail;
  expanded: boolean;
  onToggle: () => void;
}) {
  const navigate = useNavigate();
  return (
    <div className="rounded-lg border border-slate-200 bg-white">
      <button
        type="button"
        className="flex w-full flex-wrap items-center gap-2 px-4 py-3 text-left"
        onClick={onToggle}
      >
        <span className="text-sm font-semibold text-slate-800">{module.title}</span>
        <Tag className="m-0">{module.subject}</Tag>
        <Tag className="m-0">{module.questionCount} 题</Tag>
        <ExpandArrow expanded={expanded} />
      </button>
      <div className="space-y-2 px-4 pb-3">
        <ModuleRefRow refStats={module.refStats} />
        <BankStatsRow stats={module.localStats} />
      </div>
      {expanded && (
        <div className="space-y-3 border-t border-slate-100 bg-slate-50/50 px-4 py-3">
          {module.questions.length === 0 ? (
            <Empty description="该真题 module 没有题目" image={Empty.PRESENTED_IMAGE_SIMPLE} />
          ) : (
            groupByPassage(module.questions).map((block, index) => (
              <SourcePassageBlock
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

function SourceExamCard({
  exam,
  detail,
  expanded,
  expandedModules,
  onToggleExpand,
  onToggleModule,
}: {
  exam: SourceExamSummary;
  detail: SourceExamDetail | undefined;
  expanded: boolean;
  expandedModules: Set<string>;
  onToggleExpand: () => void;
  onToggleModule: (moduleId: string) => void;
}) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white">
      <div className="flex items-start gap-3 px-4 py-3">
        <button type="button" className="pt-1" onClick={onToggleExpand}>
          <ExpandArrow expanded={expanded} />
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-base font-semibold text-slate-800">{exam.title}</span>
            <Tag className="m-0">考号 {exam.externalId}</Tag>
            {exam.category && <Tag className="m-0">{exam.category}</Tag>}
            <Tag className="m-0">{exam.questionCount} 题</Tag>
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {exam.series ?? '未标注来源系列'} · {exam.modules.length} 个真题 module
          </div>
        </div>
      </div>
      {expanded && (
        <div className="space-y-3 border-t border-slate-100 bg-slate-50/50 px-4 py-3">
          {detail === undefined ? (
            <div className="flex justify-center py-6">
              <Spin />
            </div>
          ) : (
            detail.modules.map((module) => (
              <SourceModuleCard
                key={module.sourceModuleId}
                module={module}
                expanded={expandedModules.has(module.sourceModuleId)}
                onToggle={() => onToggleModule(module.sourceModuleId)}
              />
            ))
          )}
        </div>
      )}
    </div>
  );
}

export function SourceBankView() {
  const [data, setData] = useState<SourceBankListResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [selectedSeries, setSelectedSeries] = useState<string[]>([]);
  const [keyword, setKeyword] = useState('');
  const [expandedExamId, setExpandedExamId] = useState<string | null>(null);
  const [detailCache, setDetailCache] = useState<Record<string, SourceExamDetail>>({});
  const [expandedModules, setExpandedModules] = useState<Set<string>>(new Set());
  const inflight = useRef<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .listSourceBank()
      .then((response) => {
        if (!cancelled) setData(response);
      })
      .catch((error: unknown) => reportApiError(error, '加载真题卷失败'))
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const ensureDetail = useCallback(
    (sourceExamId: string) => {
      if (detailCache[sourceExamId] !== undefined || inflight.current.has(sourceExamId)) return;
      inflight.current.add(sourceExamId);
      api
        .getSourceBankDetail(sourceExamId)
        .then((detail) => setDetailCache((prev) => ({ ...prev, [sourceExamId]: detail })))
        .catch((error: unknown) => reportApiError(error, '加载真题 module 失败'))
        .finally(() => inflight.current.delete(sourceExamId));
    },
    [detailCache]
  );

  const toggleExpand = (sourceExamId: string) => {
    setExpandedExamId((prev) => (prev === sourceExamId ? null : sourceExamId));
    if (expandedExamId !== sourceExamId) ensureDetail(sourceExamId);
  };

  const toggleModule = (moduleId: string) => {
    setExpandedModules((prev) => {
      const next = new Set(prev);
      if (next.has(moduleId)) next.delete(moduleId);
      else next.add(moduleId);
      return next;
    });
  };

  const series = data?.series ?? [];
  const papers = (data?.items ?? []).filter((exam) => {
    if (selectedSeries.length > 0 && !selectedSeries.includes(exam.series ?? '未标注')) {
      return false;
    }
    const trimmed = keyword.trim().toLowerCase();
    if (trimmed === '') return true;
    return (
      exam.title.toLowerCase().includes(trimmed) ||
      exam.externalId.includes(trimmed) ||
      (exam.series ?? '').toLowerCase().includes(trimmed)
    );
  });

  const seriesGroups = [...series, ...(papers.some((exam) => exam.series === null) ? ['未标注'] : [])];

  return (
    <div className="flex min-h-0 flex-1 gap-4">
      <aside className="w-[22%] shrink-0">
        <div className="flex h-full flex-col rounded-lg border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2">
            <span className="text-sm font-semibold text-slate-800">来源系列</span>
            {selectedSeries.length > 0 && (
              <Button size="small" onClick={() => setSelectedSeries([])}>
                重置
              </Button>
            )}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
            <label className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm text-slate-700 hover:bg-slate-50">
              <Checkbox
                checked={selectedSeries.length === 0}
                onChange={() => {
                  if (selectedSeries.length > 0) setSelectedSeries([]);
                }}
              />
              <span>不限</span>
            </label>
            {seriesGroups.map((name) => (
              <label
                key={name}
                className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
              >
                <Checkbox
                  checked={selectedSeries.includes(name)}
                  onChange={(event) =>
                    setSelectedSeries((prev) =>
                      event.target.checked
                        ? [...prev, name]
                        : prev.filter((item) => item !== name)
                    )
                  }
                />
                <span className="truncate">{name}</span>
              </label>
            ))}
          </div>
        </div>
      </aside>
      <section className="flex min-w-0 flex-1 flex-col">
        <div className="mb-3 flex items-center gap-2">
          <span className="text-sm text-slate-500">真题卷是导入的原始考号，可直接套用到系统组卷的 Module</span>
          <Input.Search
            allowClear
            placeholder="搜索真题卷"
            className="ml-auto w-[40%] min-w-[12rem]"
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
          />
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
          {loading ? (
            <div className="flex justify-center py-16">
              <Spin />
            </div>
          ) : papers.length === 0 ? (
            <Empty description="还没有导入真题卷" />
          ) : (
            papers.map((exam) => (
              <SourceExamCard
                key={exam.sourceExamId}
                exam={exam}
                detail={detailCache[exam.sourceExamId]}
                expanded={expandedExamId === exam.sourceExamId}
                expandedModules={expandedModules}
                onToggleExpand={() => toggleExpand(exam.sourceExamId)}
                onToggleModule={toggleModule}
              />
            ))
          )}
        </div>
      </section>
    </div>
  );
}
