import { t, format } from "./i18n";
import {
  validate,
  type Dataset,
  type Cell,
  type ChartConfig,
  type Aggregation,
} from "./contracts";
import { statistics, type Row } from "./data-engine";
export const RENDER_LIMIT = 1000,
  CATEGORY_LIMIT = 50;
export type Point = {
  x: Cell;
  y: number | null;
  series: string;
  n: number;
  rows: number;
  lower?: number;
  upper?: number;
  closed?: boolean;
};
export type ChartResult = {
  points: Point[];
  display: Point[];
  excluded: number;
  missingMeasures: number;
  omittedGroups: number;
  inputRows: number;
  reduced: boolean;
  note: string;
};
export function aggregate(rows: Row[], a: Aggregation) {
  const values = rows.map((r) => (a.columnId ? r[a.columnId] : null));
  const n = a.columnId ? values.filter((v) => v !== null).length : rows.length;
  return {
    value: a.op === "count" ? n : statistics(values)[a.op],
    n,
  };
}
export function sample<T>(values: T[], limit = RENDER_LIMIT): T[] {
  if (values.length <= limit) return values;
  return Array.from(
    {
      length: limit,
    },
    (_, i) => values[Math.round((i * (values.length - 1)) / (limit - 1))],
  );
}
export function histogram(values: number[], bins: number): Point[] {
  if (!Number.isInteger(bins) || bins < 1 || bins > 50)
    throw Error("Bins: 1–50.");
  if (!values.length) return [];
  const min = Math.min(...values),
    max = Math.max(...values);
  if (min === max)
    return [
      {
        x: `[${min}, ${max}]`,
        y: values.length,
        n: values.length,
        rows: values.length,
        series: t("Број"),
        lower: min,
        upper: max,
        closed: true,
      },
    ];
  // Interpolate rather than max-min, which can overflow for finite endpoints.
  const edges = Array.from(
    {
      length: bins + 1,
    },
    (_, i) =>
      i === 0
        ? min
        : i === bins
          ? max
          : min * (1 - i / bins) + max * (i / bins),
  );
  if (edges.some((e, i) => i > 0 && e <= edges[i - 1]))
    throw Error(t("Премногу bins за бројчената прецизност; намали bins."));
  const counts = Array(bins).fill(0) as number[];
  for (const v of values) {
    let i = 0;
    while (i < bins - 1 && v >= edges[i + 1]) i++;
    counts[i]++;
  }
  return counts.map((n, i) => ({
    x: `[${edges[i]}, ${edges[i + 1]}${i === bins - 1 ? "]" : ")"}`,
    y: n,
    n,
    rows: n,
    series: t("Број"),
    lower: edges[i],
    upper: edges[i + 1],
    closed: i === bins - 1,
  }));
}
export function chartData(
  d: Dataset,
  rows: Row[],
  c: ChartConfig,
): ChartResult {
  const errors = validate("ChartConfig", c, d);
  if (errors.length) throw Error(errors.map((e) => e.message).join(" "));
  let excluded = 0,
    missingMeasures = 0,
    omittedGroups = 0,
    points: Point[] = [];
  if (c.type === "histogram") {
    const values = rows.flatMap((r) =>
      typeof r[c.x] === "number" ? [r[c.x] as number] : [],
    );
    excluded = rows.length - values.length;
    points = histogram(values, c.bins ?? 10);
  } else if (c.type === "scatter") {
    points = rows.flatMap((r) =>
      typeof r[c.x] === "number" && typeof r[c.y!] === "number"
        ? [
            {
              x: r[c.x],
              y: r[c.y!] as number,
              n: 1,
              rows: 1,
              series: c.title,
            },
          ]
        : [],
    );
    excluded = rows.length - points.length;
  } else {
    const xCol = d.columns.find((x) => x.id === c.x)!;
    const groups = new Map<
      string,
      {
        x: Cell;
        series: string;
        rows: Row[];
      }
    >();
    const seriesKeys = new Set<string>();
    for (const r of rows) {
      let x = r[c.x];
      if (x === null && c.type === "line") {
        excluded++;
        continue;
      }
      if (x !== null && xCol.type === "date" && c.period)
        x = String(x).slice(
          0,
          c.period === "year" ? 4 : c.period === "month" ? 7 : 10,
        );
      const series = c.series ? JSON.stringify(r[c.series]) : c.title;
      seriesKeys.add(series);
      const key = JSON.stringify([x, series]);
      if (!groups.has(key))
        groups.set(key, {
          x,
          series,
          rows: [],
        });
      groups.get(key)!.rows.push(r);
      if (c.aggregation!.columnId && r[c.aggregation!.columnId] === null)
        missingMeasures++;
    }
    if (seriesKeys.size > 10)
      throw Error(
        t("Повеќе од 10 серии. Филтрирај или избери друга series колона."),
      );
    let entries = [...groups.values()];
    if (c.type === "bar") {
      const totals = new Map<
        string,
        {
          x: Cell;
          rows: Row[];
        }
      >();
      for (const g of entries) {
        const k = JSON.stringify(g.x);
        if (!totals.has(k))
          totals.set(k, {
            x: g.x,
            rows: [],
          });
        totals.get(k)!.rows.push(...g.rows);
      }
      if (totals.size > CATEGORY_LIMIT && !c.topN)
        throw Error(
          format(
            "Има %1$s категории. Избери експлицитен Top N (до 50) или филтрирај.",
            totals.size,
          ),
        );
      if (c.topN && totals.size > c.topN) {
        const ranked = [...totals.values()].sort(
          (a, b) =>
            (aggregate(b.rows, c.aggregation!).value ?? -Infinity) -
              (aggregate(a.rows, c.aggregation!).value ?? -Infinity) ||
            JSON.stringify(a.x).localeCompare(JSON.stringify(b.x)),
        );
        const keep = new Set(
          ranked.slice(0, c.topN).map((g) => JSON.stringify(g.x)),
        );
        const remaining = entries.filter((g) => !keep.has(JSON.stringify(g.x)));
        entries = entries.filter((g) => keep.has(JSON.stringify(g.x)));
        omittedGroups = totals.size - c.topN;
        if (c.other) {
          // Reaggregate source rows, never average averages or sum medians.
          const others = new Map<string, Row[]>();
          for (const g of remaining) {
            if (!others.has(g.series)) others.set(g.series, []);
            others.get(g.series)!.push(...g.rows);
          }
          let label = t("Other (останати)");
          while (totals.has(JSON.stringify(label))) label += " *";
          for (const [series, rs] of others)
            entries.push({
              x: label,
              series,
              rows: rs,
            });
        }
      }
    }
    entries.sort((a, b) =>
      a.x === b.x
        ? a.series.localeCompare(b.series)
        : a.x === null
          ? 1
          : b.x === null
            ? -1
            : a.x < b.x
              ? -1
              : 1,
    );
    points = entries
      .map((g) => ({
        ...aggregate(g.rows, c.aggregation!),
        x: g.x,
        series: g.series,
        rows: g.rows.length,
      }))
      .map(({ value, ...p }) => ({
        ...p,
        y: value,
      }));
  }
  let visible = points;
  if (
    (c.type === "scatter" || c.type === "line") &&
    points.length > RENDER_LIMIT
  ) {
    if (c.reduction !== "sample")
      throw Error(
        format(
          "%1$s точки: избери означено display reduction до %2$s точки или филтрирај.",
          points.length,
          RENDER_LIMIT,
        ),
      );
    if (c.type === "line") {
      // Sample aligned X positions, preserving gaps across every series.
      const xs = [...new Set(points.map((p) => JSON.stringify(p.x)))];
      const seriesCount = new Set(points.map((p) => p.series)).size;
      const chosen = new Set(
        sample(xs, Math.max(2, Math.floor(RENDER_LIMIT / seriesCount))),
      );
      visible = points.filter((p) => chosen.has(JSON.stringify(p.x)));
    } else visible = sample(points);
  }
  return {
    points,
    display: visible,
    excluded,
    missingMeasures,
    omittedGroups,
    inputRows: rows.length,
    reduced: visible.length < points.length,
    note:
      c.type === "histogram"
        ? t(
            "Еднакви bins: [долна, горна), последниот ја вклучува горната граница.",
          )
        : c.type === "scatter"
          ? t("Една точка по валиден пар; без агрегација.")
          : format(
              "Агрегација: %1$s; null мерки се исклучуваат, не стануваат нула.",
              c.aggregation!.op,
            ),
  };
}
