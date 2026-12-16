import { AppstoreOutlined, UnorderedListOutlined } from '@ant-design/icons';

export type ViewMode = 'list' | 'grid';

type ViewToggleProps = {
  value: ViewMode;
  onChange: (value: ViewMode) => void;
};

const BASE = 'flex h-8 w-10 items-center justify-center text-base transition';

export function ViewToggle({ value, onChange }: ViewToggleProps) {
  const active = 'bg-sky-200 text-slate-900';
  const idle = 'bg-white text-slate-500 hover:bg-slate-50';

  return (
    <div className="inline-flex overflow-hidden rounded-full border border-slate-400">
      <button
        type="button"
        aria-label="列表视图"
        aria-pressed={value === 'list'}
        title="列表视图"
        onClick={() => onChange('list')}
        className={`${BASE} border-r border-slate-400 ${value === 'list' ? active : idle}`}
      >
        <UnorderedListOutlined />
      </button>
      <button
        type="button"
        aria-label="卡片视图"
        aria-pressed={value === 'grid'}
        title="卡片视图"
        onClick={() => onChange('grid')}
        className={`${BASE} ${value === 'grid' ? active : idle}`}
      >
        <AppstoreOutlined />
      </button>
    </div>
  );
}
