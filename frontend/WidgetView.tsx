import { t, format } from "./i18n";
import React, { useEffect, useState } from "react";
import type { Dataset, Widget } from "./contracts";
import type { WidgetResult } from "./query-engine";
import { display } from "./data-engine";
import ChartView from "./ChartView";
import { downloadCsv, widgetCsv } from "./export";
export default function WidgetView({
  widget,
  result,
  dataset,
  indices,
}: {
  widget: Widget;
  result?: WidgetResult;
  dataset: Dataset;
  indices: number[];
}) {
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [indices, widget]);
  if (result?.error) return <p role="alert">{result.error}</p>;
  const exportButton = (
    <button
      disabled={!result}
      onClick={() =>
        downloadCsv(
          widgetCsv(widget, result!, dataset, indices),
          widget.title + "-results",
        )
      }
    >
      {t("Извези резултати (CSV)")}
    </button>
  );
  if (!indices.length)
    return (
      <>
        <p className="ds-empty">{t("Нема податоци за тековните филтри.")}</p>
        {exportButton}
      </>
    );
  if (widget.kind === "chart" && result?.chart)
    return (
      <ChartView
        config={widget.chart!}
        result={result.chart}
        dataset={dataset}
      />
    );
  if (widget.kind === "kpi" && result?.kpi)
    return (
      <>
        <div className="ds-kpis">
          <article>
            <span>
              {widget.aggregation!.op} ·{" "}
              {dataset.columns.find(
                (c) => c.id === widget.aggregation!.columnId,
              )?.name ?? t("Сите редици")}
            </span>
            <strong>
              {result.kpi.value === null
                ? widget.aggregation!.op === "stddev" && result.kpi.n < 2
                  ? t("Недоволно податоци")
                  : result.kpi.n
                    ? t("Над бројчениот опсег")
                    : t("Нема податоци")
                : display(result.kpi.value)}
            </strong>
            <small>
              {widget.unit} {t("· valid n=")} {result.kpi.n} {t("· редици=")}{" "}
              {indices.length}
            </small>
          </article>
        </div>
        {exportButton}
      </>
    );
  if (widget.kind === "correlation" && result?.matrix)
    return (
      <>
        {exportButton}
        <p>
          {t(
            "Pairwise complete · минимум 3 парови · корелација ≠ причинско влијание",
          )}
        </p>
        <div className="table-scroll" tabIndex={0} role="region" aria-label={t("Табела со хоризонтално скролање")}>
          <table className="ds-matrix">
            <thead>
              <tr>
                <th>{t("Мерка")}</th>
                {widget.columns!.map((id) => (
                  <th key={id}>
                    {dataset.columns.find((c) => c.id === id)!.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {result.matrix.map((row, i) => (
                <tr key={i}>
                  <th>
                    {
                      dataset.columns.find((c) => c.id === widget.columns![i])!
                        .name
                    }
                  </th>
                  {row.map((p, j) => (
                    <td
                      key={j}
                      style={{
                        background:
                          p.r === null
                            ? "#f3f4f6"
                            : `hsl(${p.r < 0 ? 5 : 210} 65% ${96 - Math.abs(p.r) * 22}%)`,
                      }}
                    >
                      {p.r === null ? "N/A" : display(p.r)}
                      <br /> {t("n=")} {p.n} {p.reason}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </>
    );
  if (widget.kind === "table") {
    const columns = dataset.columns.filter(
      (c) => !widget.columns || widget.columns.includes(c.id),
    );
    return (
      <>
        {exportButton}
        <div className="table-scroll" tabIndex={0} role="region" aria-label={t("Табела со хоризонтално скролање")}>
          <table>
            <thead>
              <tr>
                {columns.map((c) => (
                  <th key={c.id}>{c.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {indices.slice((page - 1) * 20, page * 20).map((i) => (
                <tr key={i}>
                  {columns.map((c) => (
                    <td key={c.id}>
                      {dataset.rows[i][c.id] === null ? (
                        <em>{t("null")}</em>
                      ) : (
                        String(dataset.rows[i][c.id])
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="actions">
          <button
            aria-label={t("Претходна страница од табелата")}
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
          >
            ←
          </button>
          <span>
            {page}/{Math.max(1, Math.ceil(indices.length / 20))} ·{" "}
            {indices.length} {t("редици")}
          </span>
          <button
            aria-label={t("Следна страница од табелата")}
            disabled={page * 20 >= indices.length}
            onClick={() => setPage((p) => p + 1)}
          >
            →
          </button>
        </div>
      </>
    );
  }
  return <p>{t("Се пресметува…")}</p>;
}
