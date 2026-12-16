import { HighlightOutlined } from '@ant-design/icons';
import type { RefObject } from 'react';
import type { HighlightColor, HighlightEntry } from '../lib/text-highlights';
import type { PalettePosition } from '../lib/use-highlight-tool';
import { HighlightPalette } from './HighlightPalette';

type HighlightToggleButtonProps = {
  active: boolean;
  onClick: () => void;
};

export function HighlightToggleButton({ active, onClick }: HighlightToggleButtonProps) {
  return (
    <button
      type="button"
      aria-pressed={active}
      title={active ? '关闭高亮工具' : '打开高亮工具'}
      onClick={onClick}
      className={`flex items-center gap-1.5 rounded-full border px-4 py-1.5 text-[15px] font-medium transition ${
        active
          ? 'border-amber-500 bg-amber-50 text-amber-800 hover:bg-amber-100'
          : 'border-slate-400 text-slate-800 hover:border-slate-900 hover:bg-slate-50'
      }`}
    >
      <HighlightOutlined />
      Highlight
    </button>
  );
}

type HighlightPaletteOverlayProps = {
  activeHighlight: HighlightEntry | null;
  palettePos: PalettePosition | null;
  paletteRef: RefObject<HTMLDivElement | null>;
  onColorChange: (color: HighlightColor) => void;
  onToggleUnderline: () => void;
  onDelete: () => void;
};

export function HighlightPaletteOverlay({
  activeHighlight,
  palettePos,
  paletteRef,
  onColorChange,
  onToggleUnderline,
  onDelete,
}: HighlightPaletteOverlayProps) {
  if (!activeHighlight || !palettePos) return null;
  return (
    <div
      ref={paletteRef}
      className="fixed z-50"
      style={{ left: palettePos.left, top: palettePos.top, transform: 'translateX(-50%)' }}
    >
      <HighlightPalette
        color={activeHighlight.color}
        underline={activeHighlight.underline}
        onColorChange={onColorChange}
        onToggleUnderline={onToggleUnderline}
        onDelete={onDelete}
      />
    </div>
  );
}
