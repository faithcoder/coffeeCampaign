import { Fragment, useEffect, useId, useRef, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Eye, X } from 'lucide-react';

export function Modal({
  title,
  children,
  close,
  busy = false,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  busy?: boolean;
  wide?: boolean;
}) {
  const id = useId(),
    ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      className={`detailDialog${wide ? ' wide' : ''}`}
      ref={ref}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      onClick={(e) => {
        if (e.target === ref.current && !busy) close();
      }}
    >
      <div className="dialogShell">
        <div className="dialogTitle">
          <h2 id={id}>{title}</h2>
          <button type="button" className="iconBtn" aria-label="Close dialog" disabled={busy} onClick={close}>
            <X />
          </button>
        </div>
        <div className="dialogBody">{children}</div>
      </div>
    </dialog>
  );
}

export function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="factsList">
      {items.map(([label, value]) => (
        <Fragment key={label}>
          <dt>{label}</dt>
          <dd>{value ?? '—'}</dd>
        </Fragment>
      ))}
    </dl>
  );
}
export type Column = { label: string; width?: string; right?: boolean; sort?: string };
type Props<T> = {
  title: string;
  columns: Column[];
  rows: T[];
  cells: (row: T, index: number) => ReactNode[];
  select: (row: T) => void;
  action?: string;
  loading?: boolean;
  sort?: string;
  desc?: boolean;
  onSort?: (key: string) => void;
};
export function AdminTable<T extends { id: string }>({
  title,
  columns,
  rows,
  cells,
  select,
  loading,
  action = 'View details',
  sort,
  desc,
  onSort,
}: Props<T>) {
  return (
    <div className="tableFrame">
      <table className="dataTable" aria-label={title} aria-busy={loading}>
        <colgroup>
          {columns.map((c) => (
            <col key={c.label} style={{ width: c.width }} />
          ))}
          <col style={{ width: 58 }} />
        </colgroup>
        <thead>
          <tr>
            {columns.map((c) => (
              <th
                scope="col"
                key={c.label}
                className={c.right ? 'amount' : ''}
                aria-sort={c.sort && sort === c.sort ? (desc ? 'descending' : 'ascending') : undefined}
              >
                {c.sort ? (
                  <button onClick={() => onSort?.(c.sort!)}>
                    {c.label}
                    {sort === c.sort ? desc ? <ArrowDown /> : <ArrowUp /> : <ArrowUpDown />}
                  </button>
                ) : (
                  c.label
                )}
              </th>
            ))}
            <th scope="col" aria-label="Actions" />
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr
              key={row.id}
              className="recordBox"
              onClick={(e) => {
                if (
                  !window.getSelection()?.toString() ||
                  (e.target instanceof Element && e.target.closest('button'))
                )
                  select(row);
              }}
            >
              {cells(row, index).map((cell, i) => (
                <td
                  key={columns[i].label}
                  data-label={columns[i].label}
                  className={columns[i].right ? 'amount' : ''}
                >
                  <div className="cellContent" title={typeof cell === 'string' ? cell : undefined}>
                    {cell}
                  </div>
                </td>
              ))}
              <td className="cellAction">
                <button className="iconBtn" aria-label={action} title={action} aria-haspopup="dialog">
                  <Eye />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && (
        <p className="empty" role="status">
          {loading ? 'Loading records…' : 'No matching records.'}
        </p>
      )}
    </div>
  );
}
export function Pager({
  page,
  size,
  total,
  onPage,
}: {
  page: number;
  size: number;
  total: number;
  onPage: (n: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / size));
  const first = Math.max(1, Math.min(page - 2, pages - 4));
  return (
    <div className="pager pagination">
      <span>
        {total ? `${(page - 1) * size + 1}–${Math.min(total, page * size)}` : 0} of {total.toLocaleString()}
      </span>
      <button
        className="iconBtn"
        disabled={page === 1}
        aria-label="Previous page"
        onClick={() => onPage(page - 1)}
      >
        <ChevronLeft />
      </button>
      {Array.from({ length: Math.min(5, pages) }, (_, i) => first + i).map((n) => (
        <button
          key={n}
          className="pageNumber"
          aria-current={n === page ? 'page' : undefined}
          onClick={() => onPage(n)}
        >
          {n}
        </button>
      ))}
      <button
        className="iconBtn"
        disabled={page >= pages}
        aria-label="Next page"
        onClick={() => onPage(page + 1)}
      >
        <ChevronRight />
      </button>
    </div>
  );
}
