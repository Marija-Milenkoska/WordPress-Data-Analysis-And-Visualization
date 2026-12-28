import { t, format } from "./i18n";
import type { Dataset, Filter, Widget, ChartConfig } from "./contracts";
import {
  profile,
  filterRows,
  groupRows,
  statistics,
  pearson,
  type GroupOptions,
} from "./data-engine";
import { chartData, aggregate, type ChartResult } from "./chart-engine";
export type Query = {
  filters: Filter[];
  measure?: string;
  group?: GroupOptions;
  correlation?: string[];
  chart?: ChartConfig;
  widgets?: Widget[];
  sort?: string;
  descending?: boolean;
};
export type WidgetResult = {
  id: string;
  error?: string;
  chart?: ChartResult;
  kpi?: ReturnType<typeof aggregate>;
  matrix?: ReturnType<typeof pearson>[][];
};
export function executeQuery(d: Dataset, q: Query, quality = profile(d)) {
  const rows = filterRows(d, q.filters),
    positions = new Map(d.rows.map((r, i) => [r, i]));
  const ordered = q.sort
    ? [...rows].sort((a, b) => {
        const x = a[q.sort!],
          y = b[q.sort!];
        return x === null
          ? y === null
            ? 0
            : 1
          : y === null
            ? -1
            : (x < y ? -1 : x > y ? 1 : 0) * (q.descending ? -1 : 1);
      })
    : rows;
  const correlation = (ids: string[]) =>
    ids.map((x) => ids.map((y) => pearson(rows, x, y)));
  const widgets = (q.widgets ?? []).map((w): WidgetResult => {
    try {
      return {
        id: w.id,
        ...(w.chart
          ? {
              chart: chartData(d, rows, w.chart),
            }
          : {}),
        ...(w.aggregation
          ? {
              kpi: aggregate(rows, w.aggregation),
            }
          : {}),
        ...(w.kind === "correlation"
          ? {
              matrix: correlation(w.columns ?? []),
            }
          : {}),
      };
    } catch (e) {
      return {
        id: w.id,
        error: (e as Error).message,
      };
    }
  });
  return {
    profile: quality,
    indices: ordered.map((r) => positions.get(r)!),
    stats: statistics(rows.map((r) => r[q.measure ?? ""] ?? null)),
    unique: q.measure
      ? new Set(rows.map((r) => r[q.measure!]).filter((v) => v !== null)).size
      : 0,
    grouped: q.group
      ? groupRows(d, rows, q.group)
      : {
          excluded: 0,
          groups: [],
        },
    matrix: correlation(q.correlation ?? []),
    ...(q.chart
      ? {
          chart: chartData(d, rows, q.chart),
        }
      : {}),
    widgets,
  };
}
export type QueryResult = ReturnType<typeof executeQuery>;
export class BoundedCache<T> {
  private entries = new Map<
    string,
    {
      value: T;
      bytes: number;
    }
  >();
  private bytes = 0;
  constructor(
    private maxEntries = 8,
    private maxBytes = 2 * 1024 * 1024,
  ) {}
  get(key: string) {
    const e = this.entries.get(key);
    if (e) {
      this.entries.delete(key);
      this.entries.set(key, e);
    }
    return e?.value;
  }
  set(key: string, value: T) {
    const size = new TextEncoder().encode(JSON.stringify(value)).byteLength;
    if (size > this.maxBytes) return;
    const old = this.entries.get(key);
    if (old) {
      this.bytes -= old.bytes;
      this.entries.delete(key);
    }
    while (
      this.entries.size >= this.maxEntries ||
      this.bytes + size > this.maxBytes
    ) {
      const first = this.entries.keys().next().value!;
      this.bytes -= this.entries.get(first)!.bytes;
      this.entries.delete(first);
    }
    this.entries.set(key, {
      value,
      bytes: size,
    });
    this.bytes += size;
  }
  get size() {
    return this.entries.size;
  }
}
