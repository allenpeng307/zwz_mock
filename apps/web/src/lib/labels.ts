import {
  SKILL_DOMAIN_LABELS,
  type ExamStatus,
  type QuestionStatus,
  type SkillDomain,
  type UserStatus,
} from '@satmock/contracts';

export const USER_STATUS_LABELS: Record<UserStatus, string> = {
  ACTIVE: '启用',
  DISABLED: '停用',
};

export const QUESTION_STATUS_LABELS: Record<QuestionStatus, string> = {
  DRAFT: '草稿',
  ACTIVE: '启用',
  FLAGGED: '已标记',
  RETIRED: '已下线',
};

export const QUESTION_STATUS_COLORS: Record<QuestionStatus, string> = {
  DRAFT: 'default',
  ACTIVE: 'green',
  FLAGGED: 'orange',
  RETIRED: 'red',
};

export const EXAM_STATUS_LABELS: Record<ExamStatus, string> = {
  DRAFT: '草稿',
  READY: '已就绪',
};

export const ATTEMPT_STATUS_LABELS: Record<string, string> = {
  NOT_STARTED: '未开始',
  IN_PROGRESS: '答题中',
  SUBMITTED: '已交卷',
  REVIEWED: '已复盘',
  VOID: '已作废',
};

export const ATTEMPT_STATUS_COLORS: Record<string, string> = {
  NOT_STARTED: 'default',
  IN_PROGRESS: 'blue',
  SUBMITTED: 'green',
  REVIEWED: 'cyan',
  VOID: 'red',
};

export function skillDomainLabel(domain: SkillDomain): string {
  return SKILL_DOMAIN_LABELS[domain];
}

// 与题目 difficulty 1-5 对应的展示档位
export const DIFFICULTY_LABELS: Record<number, string> = {
  1: '容易',
  2: '偏易',
  3: '中等',
  4: '偏难',
  5: '困难',
};

export function difficultyLabel(level: number | null): string {
  if (level === null) return '—';
  return DIFFICULTY_LABELS[level] ?? '—';
}

// 模块/试卷级中位用时，以分钟为单位展示
export function formatMinutes(ms: number | null): string {
  if (ms === null) return '—';
  return `${Math.max(1, Math.round(ms / 60000))} 分钟`;
}

export function formatDuration(totalSec: number): string {
  if (totalSec <= 0) return '未设置';
  const minutes = Math.floor(totalSec / 60);
  const seconds = totalSec % 60;
  return seconds === 0 ? `${minutes} 分钟` : `${minutes} 分 ${seconds} 秒`;
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('zh-CN', { hour12: false });
}

export function formatDurationMs(ms: number | null): string {
  if (ms === null) return '—';
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function formatPercent(value: number | null): string {
  if (value === null) return '—';
  return `${Math.round(value * 1000) / 10}%`;
}

export function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSec / 60);
  const seconds = totalSec % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}
