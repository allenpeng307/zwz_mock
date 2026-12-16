export const HIGHLIGHT_COLORS = ['yellow', 'blue', 'pink'] as const;
export type HighlightColor = (typeof HIGHLIGHT_COLORS)[number];

export type HighlightEntry = {
  id: string;
  scope: string;
  start: number;
  end: number;
  color: HighlightColor;
  underline: boolean;
};

export type HighlightSelection = {
  scope: string;
  start: number;
  end: number;
};

const STORAGE_PREFIX = 'satmock.highlights.';

function storageKey(attemptId: string): string {
  return `${STORAGE_PREFIX}${attemptId}`;
}

export function loadAttemptHighlights(attemptId: string): Record<string, HighlightEntry[]> {
  if (!attemptId) return {};
  const raw = window.localStorage.getItem(storageKey(attemptId));
  if (raw === null) return {};
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('本机保存的高亮记录格式无效');
  }
  return parsed as Record<string, HighlightEntry[]>;
}

export function saveAttemptHighlights(
  attemptId: string,
  highlightsByQuestion: Record<string, HighlightEntry[]>
): void {
  if (!attemptId) return;
  window.localStorage.setItem(storageKey(attemptId), JSON.stringify(highlightsByQuestion));
}

export function createHighlightId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function elementForNode(node: Node): Element | null {
  return node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
}

function textOffsetInScope(scope: HTMLElement, node: Node, offset: number): number | null {
  if (!scope.contains(node)) return null;
  const preRange = document.createRange();
  preRange.selectNodeContents(scope);
  preRange.setEnd(node, offset);
  return preRange.toString().length;
}

export function resolveHighlightSelection(
  root: HTMLElement,
  range: Range
): HighlightSelection | null {
  const startScope =
    elementForNode(range.startContainer)?.closest<HTMLElement>('[data-highlight-scope]') ?? null;
  if (!startScope || !root.contains(startScope)) return null;
  if (!startScope.contains(range.endContainer)) return null;
  const scope = startScope.dataset.highlightScope;
  if (!scope) return null;
  const start = textOffsetInScope(startScope, range.startContainer, range.startOffset);
  const end = textOffsetInScope(startScope, range.endContainer, range.endOffset);
  if (start === null || end === null || end <= start) return null;
  return { scope, start, end };
}

export function createRangeFromOffsets(
  scope: HTMLElement,
  start: number,
  end: number
): Range | null {
  if (end <= start) return null;
  const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
  let position = 0;
  let startNode: Text | null = null;
  let startOffset = 0;
  let endNode: Text | null = null;
  let endOffset = 0;
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    const length = node.data.length;
    if (startNode === null && start <= position + length) {
      startNode = node;
      startOffset = start - position;
    }
    if (startNode !== null && end <= position + length) {
      endNode = node;
      endOffset = end - position;
      break;
    }
    position += length;
  }
  if (startNode === null || endNode === null) return null;
  const range = document.createRange();
  range.setStart(startNode, startOffset);
  range.setEnd(endNode, endOffset);
  if (range.collapsed) return null;
  return range;
}

export function addHighlightEntry(
  entries: HighlightEntry[],
  entry: HighlightEntry
): HighlightEntry[] {
  const next: HighlightEntry[] = [];
  for (const existing of entries) {
    if (
      existing.scope !== entry.scope ||
      existing.end <= entry.start ||
      existing.start >= entry.end
    ) {
      next.push(existing);
      continue;
    }
    if (existing.start < entry.start) {
      next.push({ ...existing, id: createHighlightId(), end: entry.start });
    }
    if (existing.end > entry.end) {
      next.push({ ...existing, id: createHighlightId(), start: entry.end });
    }
  }
  next.push(entry);
  return next.sort((left, right) => left.start - right.start);
}
