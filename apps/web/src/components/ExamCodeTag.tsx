import { CopyOutlined } from '@ant-design/icons';
import { Tag, Tooltip, message } from 'antd';

type ExamCodeTagProps = {
  code: string | null | undefined;
  emptyText?: string;
  className?: string;
};

export function ExamCodeTag({ code, emptyText, className }: ExamCodeTagProps) {
  if (!code) {
    return emptyText ? <Tag className={className}>{emptyText}</Tag> : null;
  }

  const copyCode = async (event: { stopPropagation: () => void }) => {
    event.stopPropagation();
    try {
      await navigator.clipboard.writeText(code);
      message.success(`短码 ${code} 已复制`);
    } catch {
      message.error('复制失败，请手动选择短码复制');
    }
  };

  return (
    <Tooltip title="点击复制短码">
      <Tag
        role="button"
        tabIndex={0}
        color="purple"
        className={`exam-code-tag cursor-pointer select-none${className ? ` ${className}` : ''}`}
        onClick={(event) => void copyCode(event)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            void copyCode(event);
          }
        }}
      >
        <span>{code}</span>
        <CopyOutlined className="exam-code-copy-icon" aria-hidden="true" />
      </Tag>
    </Tooltip>
  );
}
