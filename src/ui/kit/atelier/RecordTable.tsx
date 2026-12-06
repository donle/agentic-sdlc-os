/**
 * @file RecordTable.tsx
 * @description 记录表。用格子画出来，不是浏览器默认表格皮。
 */

import type { ReactNode } from 'react';

export interface RecordColumn<T> {
  readonly id: string;
  readonly header: string;
  readonly width?: string;
  readonly cell: (row: T) => ReactNode;
}

export function RecordTable<T extends { id: string }>({
  columns,
  rows,
  empty = '还没有记录',
}: {
  columns: ReadonlyArray<RecordColumn<T>>;
  rows: ReadonlyArray<T>;
  empty?: string;
}) {
  const template = columns.map((column) => column.width ?? 'minmax(0, 1fr)').join(' ');
  return (
    <div className="atelier atelier-table" role="table">
      <div
        className="atelier-table__row is-head"
        role="row"
        style={{ gridTemplateColumns: template }}
      >
        {columns.map((column) => (
          <span key={column.id} role="columnheader">
            {column.header}
          </span>
        ))}
      </div>
      {rows.length === 0 ? (
        <div className="atelier-table__empty">{empty}</div>
      ) : (
        rows.map((row) => (
          <div
            key={row.id}
            className="atelier-table__row"
            role="row"
            style={{ gridTemplateColumns: template }}
          >
            {columns.map((column) => (
              <span key={column.id} role="cell">
                {column.cell(row)}
              </span>
            ))}
          </div>
        ))
      )}
    </div>
  );
}
