import {
  AimOutlined,
  ClockCircleOutlined,
  DashboardOutlined,
  DotChartOutlined,
  OrderedListOutlined,
  RiseOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import type { ReactNode } from 'react';
import type { BankStats } from '@satmock/contracts';
import { formatMinutes, formatPercent } from '../lib/labels';

function Chip({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs text-slate-500">
      <span className="text-slate-400">{icon}</span>
      <span>{label}</span>
      <span className="font-medium text-slate-800">{value}</span>
    </span>
  );
}

function Divider() {
  return <span className="mx-1 h-3 w-px bg-slate-200" />;
}

function scoreText(value: number | null): string {
  return value === null ? '—' : String(Math.round(value * 100) / 100);
}

// 题库视图通用的统计条：试卷行 / 模块卡 / 题目行共用
export function BankStatsRow({
  stats,
  showParticipants = true,
}: {
  stats: BankStats;
  showParticipants?: boolean;
}) {
  const cells = [
    showParticipants && (
      <Chip
        key="participants"
        icon={<TeamOutlined />}
        label="参与数"
        value={stats.participants > 0 ? String(stats.participants) : '—'}
      />
    ),
    <Chip key="accuracy" icon={<AimOutlined />} label="正确率" value={formatPercent(stats.accuracy)} />,
    <Chip
      key="count"
      icon={<OrderedListOutlined />}
      label="题目数"
      value={String(stats.questionCount)}
    />,
    <Chip
      key="medianScore"
      icon={<DashboardOutlined />}
      label="中位分"
      value={scoreText(stats.medianScorePercent)}
    />,
    <Chip
      key="variance"
      icon={<DotChartOutlined />}
      label="方差"
      value={scoreText(stats.scoreVariance)}
    />,
    <Chip
      key="medianTime"
      icon={<ClockCircleOutlined />}
      label="中位用时"
      value={formatMinutes(stats.medianTimeMs)}
    />,
    <Chip
      key="discrimination"
      icon={<RiseOutlined />}
      label="区分量"
      value={stats.discrimination === null ? '—' : String(stats.discrimination)}
    />,
  ].filter(Boolean);

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      {cells.map((cell, index) => (
        <span key={index} className="inline-flex items-center">
          {index > 0 && <Divider />}
          {cell}
        </span>
      ))}
    </div>
  );
}
