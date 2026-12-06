/**
 * @file SearchPaper.tsx
 * @description 搜索纸面。单行纸加一颗清除钮，不是 search input。
 */

import { PaperLine } from './PaperLine.tsx';

export function SearchPaper({
  value,
  onChange,
  placeholder = '搜一搜',
  ariaLabel = '搜索',
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
}) {
  return (
    <div className="atelier atelier-search">
      <PaperLine
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        ariaLabel={ariaLabel}
      />
      {value !== '' ? (
        <button type="button" className="atelier-search__clear" onClick={() => onChange('')}>
          清除
        </button>
      ) : null}
    </div>
  );
}
