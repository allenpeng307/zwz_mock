import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type RefObject } from 'react';
import {
  addHighlightEntry,
  createHighlightId,
  createRangeFromOffsets,
  loadAttemptHighlights,
  resolveHighlightSelection,
  saveAttemptHighlights,
  type HighlightColor,
  type HighlightEntry,
} from './text-highlights';

export type PalettePosition = { left: number; top: number };

export type HighlightToolState = {
  highlighterOn: boolean;
  toggleHighlighter: () => void;
  contentRootRef: RefObject<HTMLDivElement | null>;
  contentClickCapture: (event: ReactMouseEvent<HTMLDivElement>) => void;
  paletteRef: RefObject<HTMLDivElement | null>;
  activeHighlight: HighlightEntry | null;
  palettePos: PalettePosition | null;
  onColorChange: (color: HighlightColor) => void;
  onToggleUnderline: () => void;
  onDelete: () => void;
};

type UseHighlightToolOptions = {
  attemptId: string;
  questionKey: string | null;
};

export function useHighlightTool({
  attemptId,
  questionKey,
}: UseHighlightToolOptions): HighlightToolState {
  const [loadedAttemptId, setLoadedAttemptId] = useState(attemptId);
  const [highlightsByQuestion, setHighlightsByQuestion] = useState<
    Record<string, HighlightEntry[]>
  >(() => loadAttemptHighlights(attemptId));
  if (loadedAttemptId !== attemptId) {
    setLoadedAttemptId(attemptId);
    setHighlightsByQuestion(loadAttemptHighlights(attemptId));
  }

  const [highlighterOn, setHighlighterOn] = useState(false);
  const [activeHighlightId, setActiveHighlightId] = useState<string | null>(null);
  const [palettePos, setPalettePos] = useState<PalettePosition | null>(null);
  const [preferredColor, setPreferredColor] = useState<HighlightColor>('yellow');

  const contentRootRef = useRef<HTMLDivElement | null>(null);
  const paletteRef = useRef<HTMLDivElement | null>(null);
  const rangeMapRef = useRef<Map<string, Range>>(new Map());
  const suppressClickRef = useRef(false);

  useEffect(() => {
    saveAttemptHighlights(attemptId, highlightsByQuestion);
  }, [attemptId, highlightsByQuestion]);

  useEffect(() => {
    setActiveHighlightId(null);
  }, [attemptId, questionKey]);

  useEffect(() => {
    const registry = CSS.highlights;
    registry.clear();
    rangeMapRef.current = new Map();
    const root = contentRootRef.current;
    const entries = questionKey ? highlightsByQuestion[questionKey] ?? [] : [];
    if (!root || entries.length === 0) return;
    const grouped = new Map<string, Range[]>();
    for (const entry of entries) {
      const scopeElement = root.querySelector<HTMLElement>(
        `[data-highlight-scope="${entry.scope}"]`
      );
      if (!scopeElement) continue;
      const range = createRangeFromOffsets(scopeElement, entry.start, entry.end);
      if (!range) continue;
      rangeMapRef.current.set(entry.id, range);
      const name = `hl-${entry.color}${entry.underline ? '-underline' : ''}`;
      const ranges = grouped.get(name) ?? [];
      ranges.push(range);
      grouped.set(name, ranges);
    }
    for (const [name, ranges] of grouped) {
      registry.set(name, new Highlight(...ranges));
    }
    return () => {
      registry.clear();
      rangeMapRef.current = new Map();
    };
  }, [attemptId, questionKey, highlightsByQuestion]);

  useEffect(() => {
    if (!activeHighlightId) {
      setPalettePos(null);
      return;
    }
    const updatePosition = () => {
      const range = rangeMapRef.current.get(activeHighlightId);
      if (!range) {
        setPalettePos(null);
        return;
      }
      const rect = range.getBoundingClientRect();
      if (
        (rect.width === 0 && rect.height === 0) ||
        rect.bottom < 0 ||
        rect.top > window.innerHeight
      ) {
        setPalettePos(null);
        return;
      }
      const left = Math.min(Math.max(rect.left + rect.width / 2, 160), window.innerWidth - 160);
      const top = rect.top >= 76 ? rect.top - 64 : rect.bottom + 12;
      setPalettePos({ left, top });
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [activeHighlightId, questionKey, highlightsByQuestion]);

  useEffect(() => {
    if (!activeHighlightId) return;
    const handleMouseDown = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (paletteRef.current?.contains(target)) return;
      if (contentRootRef.current?.contains(target)) return;
      setActiveHighlightId(null);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setActiveHighlightId(null);
    };
    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [activeHighlightId]);

  useEffect(() => {
    const resetSuppressClick = () => {
      suppressClickRef.current = false;
    };
    document.addEventListener('mousedown', resetSuppressClick, true);
    return () => document.removeEventListener('mousedown', resetSuppressClick, true);
  }, []);

  useEffect(() => {
    if (!highlighterOn) return;
    const handleMouseUp = () => {
      const selection = window.getSelection();
      const root = contentRootRef.current;
      if (!selection || selection.rangeCount === 0 || selection.isCollapsed || !root) return;
      const resolved = resolveHighlightSelection(root, selection.getRangeAt(0));
      if (!resolved) return;
      if (!questionKey) return;
      const entry: HighlightEntry = {
        id: createHighlightId(),
        scope: resolved.scope,
        start: resolved.start,
        end: resolved.end,
        color: preferredColor,
        underline: false,
      };
      suppressClickRef.current = true;
      setHighlightsByQuestion((current) => ({
        ...current,
        [questionKey]: addHighlightEntry(current[questionKey] ?? [], entry),
      }));
      setActiveHighlightId(entry.id);
      selection.removeAllRanges();
    };
    document.addEventListener('mouseup', handleMouseUp);
    return () => document.removeEventListener('mouseup', handleMouseUp);
  }, [highlighterOn, preferredColor, questionKey]);

  const activeHighlight =
    activeHighlightId && questionKey
      ? (highlightsByQuestion[questionKey] ?? []).find((entry) => entry.id === activeHighlightId) ??
        null
      : null;

  const toggleHighlighter = () => {
    setHighlighterOn((value) => !value);
    setActiveHighlightId(null);
  };

  const findHighlightAtPoint = (clientX: number, clientY: number): HighlightEntry | null => {
    if (!questionKey) return null;
    const entries = highlightsByQuestion[questionKey] ?? [];
    for (const entry of entries) {
      const range = rangeMapRef.current.get(entry.id);
      if (!range) continue;
      for (const rect of range.getClientRects()) {
        if (
          clientX >= rect.left - 1 &&
          clientX <= rect.right + 1 &&
          clientY >= rect.top - 1 &&
          clientY <= rect.bottom + 1
        ) {
          return entry;
        }
      }
    }
    return null;
  };

  const contentClickCapture = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const hit = findHighlightAtPoint(event.clientX, event.clientY);
    if (hit) {
      setActiveHighlightId(hit.id);
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    setActiveHighlightId(null);
  };

  const updateActiveHighlight = (updater: (entry: HighlightEntry) => HighlightEntry) => {
    if (!questionKey || !activeHighlightId) return;
    const targetId = activeHighlightId;
    setHighlightsByQuestion((current) => ({
      ...current,
      [questionKey]: (current[questionKey] ?? []).map((entry) =>
        entry.id === targetId ? updater(entry) : entry
      ),
    }));
  };

  const onColorChange = (color: HighlightColor) => {
    setPreferredColor(color);
    updateActiveHighlight((entry) => ({ ...entry, color }));
  };

  const onToggleUnderline = () => {
    updateActiveHighlight((entry) => ({ ...entry, underline: !entry.underline }));
  };

  const onDelete = () => {
    if (!questionKey || !activeHighlightId) return;
    const targetId = activeHighlightId;
    setHighlightsByQuestion((current) => ({
      ...current,
      [questionKey]: (current[questionKey] ?? []).filter((entry) => entry.id !== targetId),
    }));
    setActiveHighlightId(null);
  };

  return {
    highlighterOn,
    toggleHighlighter,
    contentRootRef,
    contentClickCapture,
    paletteRef,
    activeHighlight,
    palettePos,
    onColorChange,
    onToggleUnderline,
    onDelete,
  };
}
