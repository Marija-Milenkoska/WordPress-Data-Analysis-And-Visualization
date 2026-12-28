import { t, format, getLanguage } from "./i18n";
import {
  validate,
  type Dataset,
  type Cell,
  type Filter,
  type Transformation,
} from "./contracts";
export type Row = Dataset["rows"][number];
export const display = (v: Cell | undefined) =>
  v == null
    ? t("Нема податоци")
    : typeof v === "number"
      ? new Intl.NumberFormat(getLanguage(), {
          maximumSignificantDigits: 10,
        }).format(v)
      : String(v);
const finite = (v: number): number | null => (Number.isFinite(v) ? v : null);
function compensated(values: number[]) {
  let sum = 0,
    correction = 0;
  for (const x of values) {
    const next = sum + x;
    correction +=
      Math.abs(sum) >= Math.abs(x) ? sum - next + x : x - next + sum;
    sum = next;
  }
  return sum + correction;
}
function centered(values: number[]) {
  const origin = values[0];
  const differences = values.map((v) => v - origin);
  // Subtract first to retain small variations around a large common offset.
  const safe = differences.every(Number.isFinite);
  const scale = Math.max(...(safe ? differences : values).map(Math.abs)) || 1;
  const scaled = safe
    ? differences.map((v) => v / scale)
    : values.map((v) => v / scale);
  const mean = compensated(scaled) / values.length;
  return {
    scale,
    values: scaled.map((v) => v - mean),
  };
}
export function statistics(values: Cell[]) {
  const numbers = values.filter(
    (v): v is number => typeof v === "number" && Number.isFinite(v),
  );
  const n = numbers.length;
  if (!n)
    return {
      n,
      sum: null,
      mean: null,
      median: null,
      min: null,
      max: null,
      stddev: null,
    };
  // Scale before summation: prevents intermediate overflow and preserves cancellation.
  const scale = Math.max(...numbers.map(Math.abs)) || 1;
  const sum = compensated(numbers.map((v) => v / scale));
  const meanScaled = sum / n;
  const deviations = centered(numbers);
  const squares = compensated(deviations.values.map((v) => v * v));
  const sorted = [...numbers].sort((a, b) => a - b);
  const mid = Math.floor(n / 2);
  return {
    n,
    sum: finite(sum * scale),
    mean: finite(meanScaled * scale),
    median: n % 2 ? sorted[mid] : sorted[mid - 1] / 2 + sorted[mid] / 2,
    min: sorted[0],
    max: sorted[n - 1],
    stddev:
      n < 2 ? null : finite(Math.sqrt(squares / (n - 1)) * deviations.scale),
  };
}
export function profile(d: Dataset) {
  const keys = d.rows.map((r) => JSON.stringify(d.columns.map((c) => r[c.id])));
  return {
    rows: d.rows.length,
    columns: d.columns.length,
    duplicates: keys.length - new Set(keys).size,
    fields: d.columns.map((c) => {
      const values = d.rows.map((r) => r[c.id]);
      const valid = values.filter((v) => v !== null);
      const invalid =
        d.invalidCells?.find((x) => x.columnId === c.id)?.rows.length ?? 0;
      const sorted =
        c.type === "number" || c.type === "date"
          ? [...valid].sort((a, b) => (a! < b! ? -1 : a! > b! ? 1 : 0))
          : [];
      return {
        id: c.id,
        missing: values.length - valid.length - invalid,
        invalid,
        distinct: new Set(valid).size,
        min: sorted[0] ?? null,
        max: sorted.at(-1) ?? null,
        examples: [...new Set(valid)].slice(0, 3),
      };
    }),
  };
}
export async function fingerprint(d: Dataset) {
  const canonical = JSON.stringify({
    columns: d.columns,
    rows: d.rows.map((r) => d.columns.map((c) => r[c.id])),
    invalidCells: d.invalidCells ?? [],
  });
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(canonical),
  );
  return Array.from(new Uint8Array(hash), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
}
export function transform(
  source: Dataset,
  op: Transformation,
  sourceFingerprint: string,
): Dataset {
  const d = structuredClone(source);
  if ((d.preparation?.operations.length ?? 0) >= 100)
    throw Error(t("Дозволени се најмногу 100 трансформации."));
  const selected = d.columns.filter((c) => op.columnIds.includes(c.id));
  if (
    new Set(op.columnIds).size !== op.columnIds.length ||
    selected.length !== op.columnIds.length ||
    (op.op !== "deduplicate" && !selected.length)
  )
    throw Error(t("Избери постојни колони."));
  if (op.op === "rename") {
    const name = op.name?.trim();
    if (
      selected.length !== 1 ||
      !name ||
      name.length > 200 ||
      d.columns.some((c) => c.id !== selected[0].id && c.name === name)
    )
      throw Error(t("Внеси уникатно име (1–200 знаци)."));
    selected[0].name = name;
  }
  if (op.op === "trim") {
    if (selected.some((c) => !["text", "category"].includes(c.type)))
      throw Error(t("Trim важи само за text/category."));
    for (const r of d.rows)
      for (const c of selected)
        if (typeof r[c.id] === "string") r[c.id] = (r[c.id] as string).trim();
  }
  if (op.op === "exclude") {
    if (selected.length === d.columns.length)
      throw Error(t("Задржи најмалку една колона."));
    d.columns = d.columns.filter((c) => !op.columnIds.includes(c.id));
    for (const r of d.rows) for (const c of selected) delete r[c.id];
  }
  const seen = new Set<string>();
  const indices = d.rows.flatMap((r, i) => {
    if (op.op === "drop-missing" && selected.some((c) => r[c.id] === null))
      return [];
    if (op.op === "deduplicate") {
      const key = JSON.stringify(d.columns.map((c) => r[c.id]));
      if (seen.has(key)) return [];
      seen.add(key);
    }
    return [i];
  });
  if (!indices.length)
    throw Error(t("Операцијата би ги отстранила сите редици. Нема промена."));
  d.rows = indices.map((i) => d.rows[i]);
  d.invalidCells = (d.invalidCells ?? [])
    .filter((c) => d.columns.some((x) => x.id === c.columnId))
    .map((c) => {
      const invalid = new Set(c.rows);
      return {
        ...c,
        rows: indices.flatMap((old, i) => (invalid.has(old) ? [i] : [])),
      };
    })
    .filter((c) => c.rows.length);
  d.preparation = {
    sourceFingerprint:
      source.preparation?.sourceFingerprint ?? sourceFingerprint,
    operations: [...(source.preparation?.operations ?? []), op],
  };
  const errors = validate("Dataset", d);
  if (errors.length) throw Error(errors[0].message);
  return d;
}
export async function replay(
  source: Dataset,
  preparation: NonNullable<Dataset["preparation"]>,
) {
  if ((await fingerprint(source)) !== preparation.sourceFingerprint)
    throw Error(t("Изворниот fingerprint не се совпаѓа."));
  return preparation.operations.reduce(
    (d, op) => transform(d, op, preparation.sourceFingerprint),
    source,
  );
}
export function filterRows(d: Dataset, filters: Filter[]): Row[] {
  for (const f of filters) {
    const e = validate("Filter", f, d);
    if (e.length) throw Error(e[0].message);
  }
  return d.rows.filter((r) =>
    filters.every((f) => {
      const v = r[f.columnId];
      if (f.op === "is-missing") return v === null;
      if (f.op === "in") return f.values!.includes(v);
      if (f.op === "contains")
        return (
          v !== null &&
          String(v)
            .toLocaleLowerCase("mk")
            .includes(String(f.values![0]).toLocaleLowerCase("mk"))
        );
      return v !== null && v >= f.min! && v <= f.max!;
    }),
  );
}
export type GroupOptions = {
  columnId: string;
  period: "day" | "month" | "year";
  missing: "include" | "exclude";
  op: "count" | "sum" | "mean" | "min" | "max";
  measure?: string;
};
export function groupRows(d: Dataset, rows: Row[], options: GroupOptions) {
  const c = d.columns.find((c) => c.id === options.columnId);
  if (!c) throw Error(t("Избери колона за групирање."));
  if (
    options.op !== "count" &&
    !d.columns.some((c) => c.id === options.measure && c.type === "number")
  )
    throw Error(t("Избери бројчена мерка."));
  const groups = new Map<
    string,
    {
      key: Cell;
      rows: Row[];
    }
  >();
  let excluded = 0;
  for (const r of rows) {
    let key = r[c.id];
    if (key === null && options.missing === "exclude") {
      excluded++;
      continue;
    }
    if (c.type === "date" && key !== null)
      key = String(key).slice(
        0,
        options.period === "year" ? 4 : options.period === "month" ? 7 : 10,
      );
    const id = JSON.stringify(key);
    if (!groups.has(id))
      groups.set(id, {
        key,
        rows: [],
      });
    groups.get(id)!.rows.push(r);
  }
  return {
    excluded,
    groups: [...groups.values()]
      .sort((a, b) =>
        a.key === null
          ? 1
          : b.key === null
            ? -1
            : a.key < b.key
              ? -1
              : a.key > b.key
                ? 1
                : 0,
      )
      .map((g) => {
        const stats = statistics(
          g.rows.map((r) => r[options.measure ?? ""] ?? null),
        );
        return {
          key: g.key,
          rows: g.rows.length,
          n: options.op === "count" ? g.rows.length : stats.n,
          value: options.op === "count" ? g.rows.length : stats[options.op],
        };
      }),
  };
}
export function pearson(rows: Row[], x: string, y: string) {
  const pairs = rows.flatMap((r) =>
    typeof r[x] === "number" &&
    typeof r[y] === "number" &&
    Number.isFinite(r[x]) &&
    Number.isFinite(r[y])
      ? [[r[x] as number, r[y] as number]]
      : [],
  );
  const n = pairs.length;
  if (n < 3)
    return {
      r: null,
      n,
      reason: t("Недоволно парови (минимум 3)"),
    };
  const dx = centered(pairs.map((p) => p[0])).values;
  const dy = centered(pairs.map((p) => p[1])).values;
  let xx = 0,
    yy = 0,
    xy = 0;
  for (let i = 0; i < n; i++) {
    const a = dx[i],
      b = dy[i];
    xx += a * a;
    yy += b * b;
    xy += a * b;
  }
  if (xx === 0 || yy === 0)
    return {
      r: null,
      n,
      reason: t("Константна колона"),
    };
  const r = finite(xy / Math.sqrt(xx) / Math.sqrt(yy));
  return {
    r: r === null ? null : Math.max(-1, Math.min(1, r)),
    n,
    reason: r === null ? t("Над бројчениот опсег") : "",
  };
}
