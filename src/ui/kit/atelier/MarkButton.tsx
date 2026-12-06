/**
 * @file MarkButton.tsx
 * @description 只放一个图标的方钮，旁边必须有可访问名称。
 */

import { Icon, type IconName } from '../Icon.tsx';
import { cx } from './shared.tsx';

export function MarkButton({
  icon,
  label,
  tone = 'quiet',
  disabled = false,
  onClick,
}: {
  icon: IconName;
  label: string;
  tone?: 'quiet' | 'wood' | 'rose';
  disabled?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      className={cx('atelier', 'atelier-mark', `is-${tone}`)}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon name={icon} size={16} />
    </button>
  );
}
