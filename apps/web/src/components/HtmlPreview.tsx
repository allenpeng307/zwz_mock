import DOMPurify from 'dompurify';

const ALLOWED_TAGS = [
  'p', 'br', 'b', 'strong', 'i', 'em', 'u', 'mark', 'div', 'sub', 'sup', 'span',
  'table', 'caption', 'thead', 'tbody', 'tr', 'th', 'td', 'ul', 'ol', 'li', 'img', 'hr',
];

const ALLOWED_ATTR = ['src', 'alt', 'width', 'height', 'colspan', 'rowspan'];

type HtmlPreviewProps = {
  html: string;
  className?: string;
  // 选项这类需要跟随外层状态变色的场景，去掉自带的文字颜色
  inheritColor?: boolean;
};

export function HtmlPreview({ html, className, inheritColor = false }: HtmlPreviewProps) {
  const safe = DOMPurify.sanitize(html, { ALLOWED_TAGS, ALLOWED_ATTR });
  return (
    <div
      className={`rich-content text-sm leading-relaxed ${
        inheritColor ? '' : 'text-slate-800'
      } ${className ?? ''}`}
      dangerouslySetInnerHTML={{ __html: safe }}
    />
  );
}
