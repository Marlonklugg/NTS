import React, { useMemo, useState } from "react";

export interface Column<T> {
  key: string;
  label: string;
  align?: "left" | "right" | "center";
  sortValue?: (row: T) => number | string | null | undefined;
  render: (row: T) => React.ReactNode;
  width?: string;
}

interface DataTableProps<T> {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T, idx: number) => string;
  onRowClick?: (row: T) => void;
  defaultSortKey?: string;
  defaultSortDir?: "asc" | "desc";
  emptyText?: string;
  rowClassName?: (row: T) => string;
  compact?: boolean;
}

export function DataTable<T>({
  rows,
  columns,
  rowKey,
  onRowClick,
  defaultSortKey,
  defaultSortDir = "desc",
  emptyText = "NO DATA",
  rowClassName,
  compact = false,
}: DataTableProps<T>) {
  const [sortKey, setSortKey] = useState<string | null>(defaultSortKey || null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">(defaultSortDir);

  const sorted = useMemo(() => {
    if (!sortKey) return rows;
    const col = columns.find((c) => c.key === sortKey);
    if (!col?.sortValue) return rows;
    const fn = col.sortValue;
    return [...rows].sort((a, b) => {
      const va = fn(a);
      const vb = fn(b);
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      const cmp = typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb));
      return sortDir === "asc" ? cmp : -cmp;
    });
  }, [rows, columns, sortKey, sortDir]);

  const handleSort = (key: string) => {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
  };

  const cellPad = compact ? "px-1 py-0.5" : "px-1.5 py-0.5";
  const headPad = compact ? "px-1 py-1" : "px-1.5 py-1";

  return (
    <div className="w-full h-full min-h-0 min-w-0 overflow-auto bg-black">
      <table className="w-full border-collapse font-mono text-[11px] tabular-nums">
        <thead className="sticky top-0 z-10 bg-[#0A0A0A] border-b border-[#262626]">
          <tr>
            {columns.map((c) => {
              const isSorted = sortKey === c.key;
              return (
                <th
                  key={c.key}
                  style={{ width: c.width }}
                  onClick={() => c.sortValue && handleSort(c.key)}
                  className={`${headPad} font-sans font-semibold text-[10px] tracking-wider uppercase border-r border-[#262626] last:border-r-0 whitespace-nowrap ${
                    isSorted ? "text-[#FF9900]" : "text-[#8C8C8C]"
                  } ${
                    c.align === "right" ? "text-right" : c.align === "center" ? "text-center" : "text-left"
                  } ${c.sortValue ? "cursor-pointer hover:bg-[#121212] hover:text-[#FF9900]" : ""}`}
                >
                  {c.label}
                  {isSorted ? (sortDir === "asc" ? " ▲" : " ▼") : ""}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {sorted.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className="px-2 py-4 text-center font-sans text-[11px] text-[#7A7A7A]">
                {emptyText}
              </td>
            </tr>
          ) : (
            sorted.map((r, i) => (
              <tr
                key={rowKey(r, i)}
                onClick={() => onRowClick?.(r)}
                className={`border-b border-[#191919] hover:bg-[#121212] ${
                  onRowClick ? "cursor-pointer" : ""
                } ${rowClassName ? rowClassName(r) : ""}`}
              >
                {columns.map((c) => (
                  <td
                    key={c.key}
                    className={`${cellPad} border-r border-[#191919] last:border-r-0 whitespace-nowrap ${
                      c.align === "right" ? "text-right" : c.align === "center" ? "text-center" : "text-left"
                    }`}
                  >
                    {c.render(r)}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
