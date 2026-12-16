import { DeleteOutlined } from '@ant-design/icons';
import { HIGHLIGHT_COLORS, type HighlightColor } from '../lib/text-highlights';

type HighlightPaletteProps = {
  color: HighlightColor;
  underline: boolean;
  onColorChange: (color: HighlightColor) => void;
  onToggleUnderline: () => void;
  onDelete: () => void;
};

const COLOR_STYLES: Record<HighlightColor, { label: string; swatch: string }> = {
  yellow: { label: '黄色高亮', swatch: '#ffe45c' },
  blue: { label: '蓝色高亮', swatch: '#cfe8ff' },
  pink: { label: '粉色高亮', swatch: '#f9d2e7' },
};

export function HighlightPalette({
  color,
  underline,
  onColorChange,
  onToggleUnderline,
  onDelete,
}: HighlightPaletteProps) {
  return (
    <div
      role="toolbar"
      aria-label="高亮样式"
      className="flex items-center gap-1.5 rounded-full border border-slate-300 bg-white px-2.5 py-2 shadow-[0_6px_24px_rgba(15,23,42,0.18)]"
    >
      {HIGHLIGHT_COLORS.map((item) => {
        const active = item === color;
        return (
          <button
            key={item}
            type="button"
            aria-label={COLOR_STYLES[item].label}
            aria-pressed={active}
            title={COLOR_STYLES[item].label}
            onClick={() => onColorChange(item)}
            className={`flex h-8 w-8 items-center justify-center rounded-full border-2 transition ${
              active
                ? 'border-slate-500 ring-2 ring-slate-300 ring-offset-1'
                : 'border-slate-300 hover:border-slate-500'
            }`}
            style={{ backgroundColor: COLOR_STYLES[item].swatch }}
          >
            {active ? (
              <svg viewBox="0 0 24 24" aria-hidden="true" className="h-4 w-4 text-slate-800">
                <path
                  d="M12 3c3.8 4.8 6 8 6 11a6 6 0 0 1-12 0c0-3 2.2-6.2 6-11Z"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinejoin="round"
                />
              </svg>
            ) : null}
          </button>
        );
      })}

      <span className="mx-0.5 h-6 w-px bg-slate-200" />

      <button
        type="button"
        aria-label="添加下划线"
        aria-pressed={underline}
        title={underline ? '取消下划线' : '添加下划线'}
        onClick={onToggleUnderline}
        className={`flex h-8 w-8 items-center justify-center rounded-full border text-slate-800 transition ${
          underline
            ? 'border-blue-600 bg-blue-50 ring-2 ring-blue-200'
            : 'border-slate-300 hover:border-slate-500'
        }`}
      >
        <span className="text-[17px] font-semibold leading-none underline decoration-2 underline-offset-[3px]">
          U
        </span>
      </button>

      <span className="mx-0.5 h-6 w-px bg-slate-200" />

      <button
        type="button"
        aria-label="删除高亮"
        title="删除高亮"
        onClick={onDelete}
        className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-300 text-[16px] text-slate-700 transition hover:border-red-400 hover:bg-red-50 hover:text-red-600"
      >
        <DeleteOutlined />
      </button>
    </div>
  );
}
