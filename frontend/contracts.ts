import { t, format } from "./i18n";
import definitions from "../plugin/datascope-wp/contracts/schema.json";
export type Cell = string | number | boolean | null;
export type ColumnSchema = {
  id: string;
  name: string;
  type: "number" | "date" | "boolean" | "category" | "text";
  nullable: boolean;
};
export type Dataset = {
  schemaVersion: 1;
  title: string;
  columns: ColumnSchema[];
  rows: Record<string, Cell>[];
  invalidCells?: {
    columnId: string;
    rows: number[];
  }[];
  preparation?: {
    sourceFingerprint: string;
    operations: Transformation[];
  };
};
export type Transformation = {
  op: "trim" | "rename" | "exclude" | "deduplicate" | "drop-missing";
  columnIds: string[];
  name?: string;
};
export type Filter = {
  columnId: string;
  op: "in" | "contains" | "range" | "is-missing";
  values?: Cell[];
  min?: number | string | null;
  max?: number | string | null;
};
export type Aggregation = {
  op: "count" | "sum" | "mean" | "median" | "min" | "max" | "stddev";
  columnId?: string;
};
export type ChartConfig = {
  type: "bar" | "line" | "scatter" | "histogram";
  x: string;
  y?: string;
  aggregation?: Aggregation;
  title: string;
  unit?: string;
  series?: string;
  bins?: number;
  topN?: number;
  other?: boolean;
  reduction?: "none" | "sample";
  period?: "day" | "month" | "year";
};
export type Widget = {
  id: string;
  kind: "chart" | "kpi" | "table" | "correlation";
  title: string;
  chart?: ChartConfig;
  aggregation?: Aggregation;
  columns?: string[];
  unit?: string;
  width?: "half" | "full";
  description?: string;
};
export type DashboardConfig = {
  configVersion: 1;
  title: string;
  datasetId: number;
  datasetRevision: number;
  widgets: Widget[];
  filters: Filter[];
  description?: string;
};
export type FieldError = {
  path: string;
  message: string;
};
type Rule = {
  $ref?: string;
  const?: unknown;
  type?: string | string[];
  enum?: unknown[];
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  minItems?: number;
  maxItems?: number;
  items?: Rule;
  properties?: Record<string, Rule>;
  required?: string[];
  additionalProperties?: boolean | Rule;
};
export function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.slice(0, 4) === "0000")
    return false;
  const date = new Date(value + "T00:00:00Z");
  return (
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}
export function validate(
  kind: keyof typeof definitions,
  value: unknown,
  dataset?: Dataset,
): FieldError[] {
  const errors: FieldError[] = [];
  const add = (path: string, message: string) => {
    if (errors.length < 100)
      errors.push({
        path,
        message,
      });
  };
  function walk(rule: Rule, v: unknown, path: string) {
    if (errors.length >= 100) return;
    if (rule.$ref)
      return walk((definitions as Record<string, Rule>)[rule.$ref], v, path);
    if ("const" in rule && v !== rule.const)
      add(path, t("Неподдржана верзија."));
    const type = v === null ? "null" : Array.isArray(v) ? "array" : typeof v;
    if (
      rule.type &&
      ![rule.type]
        .flat()
        .some(
          (t) =>
            t === type ||
            (t === "integer" && typeof v === "number" && Number.isInteger(v)),
        )
    ) {
      add(path, t("Невалиден тип."));
      return;
    }
    if (rule.enum && !rule.enum.includes(v))
      add(path, t("Непозната вредност."));
    if (
      typeof v === "number" &&
      (!Number.isFinite(v) ||
        (rule.minimum !== undefined && v < rule.minimum) ||
        (rule.maximum !== undefined && v > rule.maximum))
    )
      add(path, t("Број над дозволениот опсег."));
    if (
      typeof v === "string" &&
      ((rule.minLength !== undefined && v.trim().length < rule.minLength) ||
        (rule.maxLength !== undefined &&
          Array.from(v).length > rule.maxLength) ||
        (rule.pattern && !new RegExp(rule.pattern).test(v)))
    )
      add(path, t("Невалиден текст/идентификатор."));
    if (Array.isArray(v)) {
      if (
        v.length < (rule.minItems ?? 0) ||
        v.length > (rule.maxItems ?? Infinity)
      )
        add(path, t("Невалиден број елементи."));
      if (rule.items)
        v.forEach((x, i) => walk(rule.items!, x, `${path}[${i}]`));
    } else if (type === "object") {
      const obj = v as Record<string, unknown>;
      for (const key of rule.required ?? [])
        if (!Object.hasOwn(obj, key))
          add(`${path}.${key}`, t("Недостига поле."));
      for (const [key, x] of Object.entries(obj)) {
        if (rule.properties && Object.hasOwn(rule.properties, key))
          walk(rule.properties[key], x, `${path}.${key}`);
        else if (rule.additionalProperties === false)
          add(`${path}.${key}`, t("Непознато поле."));
        else if (typeof rule.additionalProperties === "object")
          walk(rule.additionalProperties, x, `${path}.${key}`);
      }
    }
  }
  walk(definitions[kind] as Rule, value, "$");
  if (errors.length) return errors;
  if (kind === "Dataset") {
    const d = value as Dataset;
    const ids = d.columns.map((c) => c.id);
    if (
      new Set(d.invalidCells?.map((c) => c.columnId)).size !==
      (d.invalidCells?.length ?? 0)
    )
      add("$.invalidCells", t("Дуплирани колони."));
    d.invalidCells?.forEach((c, i) => {
      if (
        !ids.includes(c.columnId) ||
        new Set(c.rows).size !== c.rows.length ||
        c.rows.some(
          (r) => r >= d.rows.length || d.rows[r]?.[c.columnId] !== null,
        )
      )
        add(`$.invalidCells[${i}]`, t("Невалидна евиденција на конверзија."));
    });
    d.preparation?.operations.forEach((op, i) => {
      if (
        new Set(op.columnIds).size !== op.columnIds.length ||
        (op.op === "deduplicate"
          ? op.columnIds.length !== 0
          : op.columnIds.length === 0) ||
        (op.op === "rename"
          ? op.columnIds.length !== 1 || !op.name?.trim()
          : op.name !== undefined)
      )
        add(`$.preparation.operations[${i}]`, t("Невалидна трансформација."));
    });
    if (new Set(ids).size !== ids.length)
      add("$.columns", t("Дуплирани column IDs."));
    if (new Set(d.columns.map((c) => c.name)).size !== ids.length)
      add("$.columns", t("Дуплирани имиња."));
    d.rows.forEach((row, i) => {
      if (
        Object.keys(row).length !== ids.length ||
        Object.keys(row).some((k) => !ids.includes(k))
      )
        add(`$.rows[${i}]`, t("Колоните не се совпаѓаат."));
      d.columns.forEach((c) => {
        const v = row[c.id];
        if (!Object.hasOwn(row, c.id) || !cellMatches(v, c))
          add(
            `$.rows[${i}].${c.id}`,
            t("Вредноста не одговара на типот/nullable."),
          );
      });
    });
  }
  if (
    kind === "DashboardConfig" ||
    kind === "Filter" ||
    kind === "Aggregation" ||
    kind === "ChartConfig" ||
    kind === "Widget"
  ) {
    if (!dataset) {
      add("$", t("Потребен е dataset за проверка на референци."));
      return errors;
    }
    const columns = new Map(dataset.columns.map((c) => [c.id, c]));
    const col = (id: string | undefined, path: string, numeric = false) => {
      if (!id || !columns.has(id)) add(path, t("Непостоечка колона."));
      else if (numeric && columns.get(id)!.type !== "number")
        add(path, t("Потребна е бројчена колона."));
    };
    const agg = (a: Aggregation, p: string) => {
      if (a.op !== "count") col(a.columnId, p + ".columnId", true);
      else if (a.columnId) col(a.columnId, p + ".columnId");
    };
    const chart = (c: ChartConfig, p: string) => {
      if (c.series) {
        col(c.series, p + ".series");
        if (!["bar", "line"].includes(c.type))
          add(p + ".series", t("Series бара bar/line."));
      }
      if (c.bins !== undefined && c.type !== "histogram")
        add(p + ".bins", t("Bins бара histogram."));
      if ((c.topN !== undefined || c.other !== undefined) && c.type !== "bar")
        add(p, t("Top N/Other бара bar."));
      if (c.other && !c.topN) add(p + ".other", t("Other бара Top N."));
      if (
        c.period !== undefined &&
        (c.type !== "line" || columns.get(c.x)?.type !== "date")
      )
        add(p + ".period", t("Период бара date line."));
      if (c.type === "bar" && columns.get(c.x)?.type === "number")
        add(p + ".x", t("Bar бара category/text/date/boolean."));
      if (c.y && c.type !== "scatter") col(c.y, p + ".y", true);
      if (c.aggregation && !["bar", "line"].includes(c.type))
        add(p + ".aggregation", t("Агрегација не е дозволена за овој график."));
      col(c.x, p + ".x", c.type === "scatter" || c.type === "histogram");
      if (c.type === "scatter") col(c.y, p + ".y", true);
      if (c.type === "bar" || c.type === "line") {
        if (!c.aggregation) add(p + ".aggregation", t("Недостига агрегација."));
        else agg(c.aggregation, p + ".aggregation");
      }
      if (
        c.type === "line" &&
        columns.has(c.x) &&
        !["number", "date"].includes(columns.get(c.x)!.type)
      )
        add(p + ".x", t("Линиски график бара датум или број."));
    };
    const widget = (w: Widget, p: string) => {
      if (w.columns) {
        if (
          !["table", "correlation"].includes(w.kind) ||
          new Set(w.columns).size !== w.columns.length
        )
          add(p + ".columns", t("Невалидни колони."));
        w.columns.forEach((id, i) =>
          col(id, `${p}.columns[${i}]`, w.kind === "correlation"),
        );
      }
      if (w.kind === "correlation" && (w.columns?.length ?? 0) < 2)
        add(p + ".columns", t("Избери најмалку две бројчени колони."));
      if (w.kind !== "chart" && w.chart)
        add(p + ".chart", t("График не е дозволен за овој widget."));
      if (w.kind !== "kpi" && w.aggregation)
        add(p + ".aggregation", t("Агрегација не е дозволена за овој widget."));
      if (w.kind === "chart") {
        if (!w.chart) add(p + ".chart", t("Недостига график."));
        else chart(w.chart, p + ".chart");
      }
      if (w.kind === "kpi") {
        if (!w.aggregation) add(p + ".aggregation", t("Недостига агрегација."));
        else agg(w.aggregation, p + ".aggregation");
      }
    };
    const filter = (f: Filter, p: string) => {
      if (f.op !== "range" && ("min" in f || "max" in f))
        add(p, t("Граници се дозволени само за range."));
      if (!["in", "contains"].includes(f.op) && "values" in f)
        add(p + ".values", t("Вредности не се дозволени за овој оператор."));
      col(f.columnId, p + ".columnId");
      const c = columns.get(f.columnId);
      if (!c) return;
      if (
        f.op === "in" &&
        (!f.values?.length ||
          f.values.some(
            (v) =>
              !cellMatches(v, {
                ...c,
                nullable: true,
              }),
          ))
      )
        add(p + ".values", t("Потребни се вредности од типот на колоната."));
      if (
        f.op === "contains" &&
        (!["text", "category"].includes(c.type) ||
          f.values?.length !== 1 ||
          typeof f.values[0] !== "string")
      )
        add(p + ".values", t("Contains бара еден текст."));
      if (f.op === "range") {
        if (
          !["number", "date"].includes(c.type) ||
          f.min == null ||
          f.max == null ||
          !cellMatches(f.min, c) ||
          !cellMatches(f.max, c) ||
          f.min > f.max
        )
          add(p, t("Невалиден интервал."));
      }
    };
    if (kind === "Aggregation") agg(value as Aggregation, "$");
    if (kind === "ChartConfig") chart(value as ChartConfig, "$");
    if (kind === "Widget") widget(value as Widget, "$");
    if (kind === "Filter") filter(value as Filter, "$");
    if (kind === "DashboardConfig") {
      const d = value as DashboardConfig;
      if (new Set(d.widgets.map((w) => w.id)).size !== d.widgets.length)
        add("$.widgets", t("Дуплирани widget IDs."));
      d.widgets.forEach((w, i) => widget(w, `$.widgets[${i}]`));
      d.filters.forEach((f, i) => filter(f, `$.filters[${i}]`));
    }
  }
  return errors;
}
export function cellMatches(v: unknown, c: ColumnSchema): boolean {
  if (v === null) return c.nullable;
  if (c.type === "number") return typeof v === "number" && Number.isFinite(v);
  if (c.type === "boolean") return typeof v === "boolean";
  return typeof v === "string" && (c.type !== "date" || validDate(v));
}
