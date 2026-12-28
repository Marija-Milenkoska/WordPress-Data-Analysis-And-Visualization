import { t, format } from "./i18n";
import type { Cell, Dataset, Widget } from "./contracts";
import type { ChartResult } from "./chart-engine";
import type { WidgetResult } from "./query-engine";

// Protect text, including whitespace/control-prefixed spreadsheet formulas.
// Real negative numbers remain numbers, with their original precision.
export function csvCell(value: Cell | undefined): string {
  let text = value == null ? "" : String(value);
  if (typeof value === "string" && /^[\s\u0000-\u001f]*[=+\-@]/u.test(text))
    text = "'" + text;
  if (
    typeof value === "string" &&
    /^[\t\r\n]/.test(text) &&
    !text.startsWith("'")
  )
    text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}
export function csv(headers: string[], rows: (Cell | undefined)[][]) {
  return (
    "﻿" +
    [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n") +
    "\r\n"
  );
}
export function datasetCsv(
  dataset: Dataset,
  indices: number[],
  columns = dataset.columns.map((c) => c.id),
) {
  const selected = dataset.columns.filter((c) => columns.includes(c.id));
  return csv(
    selected.map((c) => `${c.name} [${c.id}]`),
    indices.map((i) => selected.map((c) => dataset.rows[i][c.id])),
  );
}
export function chartCsv(result: ChartResult) {
  return csv(
    [
      "x",
      "series",
      "value",
      "valid_n",
      "rows",
      "bin_lower",
      "bin_upper",
      "upper_inclusive",
    ],
    result.points.map((p) => [
      p.x,
      p.series,
      p.y,
      p.n,
      p.rows,
      p.lower,
      p.upper,
      p.closed,
    ]),
  );
}
export function widgetCsv(
  widget: Widget,
  result: WidgetResult,
  dataset: Dataset,
  indices: number[],
) {
  if (result.error) throw Error(result.error);
  if (result.chart) return chartCsv(result.chart);
  if (result.kpi)
    return csv(
      ["aggregation", "column_id", "value", "valid_n", "rows", "unit"],
      [
        [
          widget.aggregation!.op,
          widget.aggregation!.columnId ?? "",
          result.kpi.value,
          result.kpi.n,
          indices.length,
          widget.unit ?? "",
        ],
      ],
    );
  if (result.matrix)
    return csv(
      ["x_column", "y_column", "r", "pairs_n", "reason"],
      result.matrix.flatMap((row, i) =>
        row.map((p, j) => [
          widget.columns![i],
          widget.columns![j],
          p.r,
          p.n,
          p.reason ?? "",
        ]),
      ),
    );
  return datasetCsv(dataset, indices, widget.columns);
}
export function filename(title: string, extension: string) {
  return (
    (title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").slice(0, 100) ||
      "datascope") +
    "." +
    extension
  );
}
export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function downloadCsv(content: string, title: string) {
  downloadBlob(
    new Blob([content], {
      type: "text/csv;charset=utf-8",
    }),
    filename(title, "csv"),
  );
}
