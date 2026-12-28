import { t, format } from "./i18n";
import Papa from "papaparse";
export type Result = {
  column: string;
  sum: number;
  count: number;
  headers: string[];
  rows: Record<string, string>[];
  values: number[];
};
// T04 preview: exact match on the first column; the full filter engine is T13.
export function previewFilter(source: Result, value: string | null): Result {
  if (value === null) return source;
  const indices = source.rows.flatMap((row, index) =>
    row[source.headers[0]] === value ? [index] : [],
  );
  const values = indices.map((index) => source.values[index]);
  const sum = values.reduce((total, number) => total + number, 0);
  if (!Number.isFinite(sum))
    throw Error(t("Збирот е над поддржаниот бројчен опсег."));
  return {
    ...source,
    rows: indices.map((index) => source.rows[index]),
    values,
    sum,
    count: values.length,
  };
}
export function analyze(csv: string, selected?: string): Result {
  if (new TextEncoder().encode(csv).length > 65536)
    throw Error(
      t("Прототипот поддржува CSV до 64 KiB. Избери помала датотека."),
    );
  const parsed = Papa.parse<Record<string, string>>(csv, {
    header: true,
    skipEmptyLines: "greedy",
  });
  const errors = parsed.errors.filter(
    (e) => e.code !== "UndetectableDelimiter",
  );
  if (errors.length) throw Error(t("CSV не е валиден: ") + errors[0].message);
  if (Object.keys(parsed.meta.renamedHeaders ?? {}).length)
    throw Error(t("Имињата на колоните мора да бидат уникатни."));
  const headers = parsed.meta.fields ?? [];
  if (
    headers.length < 1 ||
    headers.length > 30 ||
    headers.some((h) => !h.trim()) ||
    new Set(headers).size !== headers.length
  )
    throw Error(t("Потребни се 1–30 уникатни, непразни имиња на колони."));
  if (!parsed.data.length || parsed.data.length > 1000)
    throw Error(t("Внеси CSV со 1–1000 редици."));
  const valid = (s: string) => s?.trim() !== "" && Number.isFinite(Number(s));
  const column =
    selected ?? headers.find((h) => parsed.data.every((r) => valid(r[h])));
  if (!column || !headers.includes(column))
    throw Error(
      t(
        "Нема целосно бројчена колона. Избери броеви со точка како децимален разделувач.",
      ),
    );
  if (!parsed.data.every((r) => valid(r[column])))
    throw Error(
      t(
        "Избраната колона има празни или невалидни броеви. Во овој прототип тие не се пополнуваат автоматски.",
      ),
    );
  const values = parsed.data.map((r) => Number(r[column]));
  const sum = values.reduce((a, b) => a + b, 0);
  if (!Number.isFinite(sum))
    throw Error(t("Збирот е над поддржаниот бројчен опсег."));
  return {
    column,
    sum,
    count: values.length,
    headers,
    rows: parsed.data,
    values,
  };
}
