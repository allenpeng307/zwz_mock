type BookmarkIconProps = {
  filled?: boolean;
  className?: string;
};

/** 书签图标：未选中为描边，选中为实心。 */
export function BookmarkIcon({ filled = false, className = '' }: BookmarkIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="1em"
      height="1em"
      className={className}
      aria-hidden="true"
      focusable="false"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={filled ? 0 : 1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M6 3h12v18l-6-3.7L6 21V3Z" />
    </svg>
  );
}
