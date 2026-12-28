import { t, format } from "./i18n";
import React, { useState, useRef, useEffect } from "react";
import {
  validate,
  type Dataset,
  type Widget,
  type Filter,
  type ChartConfig,
  type Aggregation,
} from "./contracts";
import { useAnalysis } from "./use-analysis";
import WidgetView from "./WidgetView";
export const widgetId = () => `w_${crypto.randomUUID().replaceAll("-", "")}`;
export const newWidget = (): Widget => ({
  id: widgetId(),
  kind: "table",
  title: t("Табела"),
  width: "full",
});
function initialChart(d: Dataset, type: ChartConfig["type"]): ChartConfig {
  const numeric = d.columns.filter((c) => c.type === "number");
  const x =
    type === "bar"
      ? d.columns.find((c) => c.type !== "number")
      : type === "line"
        ? d.columns.find((c) => ["date", "number"].includes(c.type))
        : numeric[0];
  return {
    type,
    x: x?.id ?? d.columns[0].id,
    title: t("Нов график"),
    ...(type === "scatter"
      ? {
          y: numeric[1]?.id ?? numeric[0]?.id ?? "",
        }
      : {}),
    ...(["bar", "line"].includes(type)
      ? {
          aggregation: {
            op: "count" as const,
          },
        }
      : {}),
    ...(type === "histogram"
      ? {
          bins: 10,
        }
      : {}),
    reduction: "none",
  };
}
export default function WidgetEditor({
  dataset,
  initial,
  filters,
  onApply,
  onCancel,
}: {
  dataset: Dataset;
  initial: Widget;
  filters: Filter[];
  onApply: (w: Widget) => void;
  onCancel: () => void;
}) {
  const editorRef=useRef<HTMLElement>(null);
  useEffect(()=>{const previous=document.activeElement as HTMLElement|null;editorRef.current?.querySelector('select')?.focus();return()=>{queueMicrotask(()=>{if(previous?.isConnected)previous.focus();});};},[]);
  const [draft, setDraft] = useState(initial),
    [preview, setPreview] = useState<Widget | null>(null);
  const numeric = dataset.columns.filter((c) => c.type === "number");
  const errors = validate("Widget", draft, dataset);
  const analysis = useAnalysis(dataset, {
    filters,
    widgets: preview ? [preview] : [],
  });
  function change(next: Widget) {
    setDraft(next);
    setPreview(null);
  }
  function chart(next: ChartConfig) {
    change({
      ...draft,
      chart: next,
    });
  }
  const c = draft.chart;
  const aggregation = draft.kind === "kpi" ? draft.aggregation : c?.aggregation;
  const setAggregation = (a: Aggregation) =>
    draft.kind === "kpi"
      ? change({
          ...draft,
          aggregation: a,
        })
      : chart({
          ...c!,
          aggregation: a,
        });
  return (
    <section ref={editorRef} className="panel ds-widget-editor" aria-label={t("Widget editor")}>
      <h3>{t("Уреди widget")}</h3>
      <div className="ds-controls">
        <label>
          {t("Вид widget")}{" "}
          <select
            value={draft.kind}
            onChange={(e) => {
              const kind = e.target.value as Widget["kind"];
              change({
                id: draft.id,
                title: draft.title,
                kind,
                width: draft.width ?? "full",
                ...(kind === "chart"
                  ? {
                      chart: initialChart(
                        dataset,
                        dataset.columns.some((c) => c.type !== "number")
                          ? "bar"
                          : "histogram",
                      ),
                    }
                  : {}),
                ...(kind === "kpi"
                  ? {
                      aggregation: {
                        op: "count",
                      },
                    }
                  : {}),
                ...(kind === "correlation"
                  ? {
                      columns: [],
                    }
                  : {}),
              });
            }}
          >
            <option value="table">{t("Табела")}</option>
            <option value="kpi">{t("KPI")}</option>
            <option value="chart">{t("График")}</option>
            <option value="correlation">{t("Корелација")}</option>
          </select>
        </label>
        <label>
          {t("Наслов на widget")}{" "}
          <input
            maxLength={200}
            value={draft.title}
            onChange={(e) =>
              change({
                ...draft,
                title: e.target.value,
              })
            }
          />
        </label>
        <label>
          {t("Опис на widget")}{" "}
          <input
            maxLength={1000}
            value={draft.description ?? ""}
            onChange={(e) =>
              change({
                ...draft,
                description: e.target.value,
              })
            }
          />
        </label>
        <label>
          {t("Ширина")}{" "}
          <select
            value={draft.width ?? "full"}
            onChange={(e) =>
              change({
                ...draft,
                width: e.target.value as Widget["width"],
              })
            }
          >
            <option value="full">{t("Цел ред")}</option>
            <option value="half">{t("Половина ред")}</option>
          </select>
        </label>
        {["table", "correlation"].includes(draft.kind) && (
          <label>
            {t("Колони на widget")}{" "}
            <select
              multiple
              value={draft.columns ?? dataset.columns.map((c) => c.id)}
              onChange={(e) =>
                change({
                  ...draft,
                  columns: Array.from(e.target.selectedOptions, (o) => o.value),
                })
              }
            >
              {(draft.kind === "correlation" ? numeric : dataset.columns).map(
                (c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ),
              )}
            </select>
          </label>
        )}
        {c && (
          <>
            <label>
              {t("Тип график")}{" "}
              <select
                value={c.type}
                onChange={(e) =>
                  chart({
                    ...initialChart(
                      dataset,
                      e.target.value as ChartConfig["type"],
                    ),
                    title: c.title,
                    ...(c.unit === undefined
                      ? {}
                      : {
                          unit: c.unit,
                        }),
                  })
                }
              >
                <option value="bar">{t("Bar — категории")}</option>
                <option value="line">{t("Line — датум/број")}</option>
                <option value="scatter">{t("Scatter — два броја")}</option>
                <option value="histogram">
                  {t("Histogram — распределба")}
                </option>
              </select>
            </label>
            <label>
              {t("X колона")}{" "}
              <select
                value={c.x}
                onChange={(e) => {
                  const next = {
                    ...c,
                    x: e.target.value,
                  };
                  if (
                    dataset.columns.find((x) => x.id === e.target.value)
                      ?.type !== "date"
                  )
                    delete next.period;
                  chart(next);
                }}
              >
                {dataset.columns.map((x) => (
                  <option
                    disabled={
                      c.type === "bar"
                        ? x.type === "number"
                        : c.type === "line"
                          ? !["date", "number"].includes(x.type)
                          : x.type !== "number"
                    }
                    key={x.id}
                    value={x.id}
                  >
                    {x.name} ({x.type})
                  </option>
                ))}
              </select>
            </label>
            {c.type === "scatter" && (
              <label>
                {t("Y колона")}{" "}
                <select
                  value={c.y ?? ""}
                  onChange={(e) =>
                    chart({
                      ...c,
                      y: e.target.value,
                    })
                  }
                >
                  <option value="">{t("Избери бројчена колона")}</option>
                  {numeric.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {["bar", "line"].includes(c.type) && (
              <label>
                {t("Серија (опционално)")}{" "}
                <select
                  value={c.series ?? ""}
                  onChange={(e) => {
                    const next = {
                      ...c,
                    };
                    if (e.target.value) next.series = e.target.value;
                    else delete next.series;
                    chart(next);
                  }}
                >
                  <option value="">{t("Без серии")}</option>
                  {dataset.columns.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {c.type === "line" &&
              dataset.columns.find((x) => x.id === c.x)?.type === "date" && (
                <label>
                  {t("Групирање по датум")}{" "}
                  <select
                    value={c.period ?? "day"}
                    onChange={(e) =>
                      chart({
                        ...c,
                        period: e.target.value as ChartConfig["period"],
                      })
                    }
                  >
                    <option value="day">{t("Ден")}</option>
                    <option value="month">{t("Месец")}</option>
                    <option value="year">{t("Година")}</option>
                  </select>
                </label>
              )}
            {c.type === "histogram" && (
              <label>
                {t("Број bins (1–50)")}{" "}
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={c.bins ?? 10}
                  onChange={(e) =>
                    chart({
                      ...c,
                      bins: Number(e.target.value),
                    })
                  }
                />
              </label>
            )}
            {c.type === "bar" && (
              <>
                <label>
                  {t("Top N (празно = сите до 50)")}{" "}
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={c.topN ?? ""}
                    onChange={(e) => {
                      const next = {
                        ...c,
                      };
                      if (e.target.value) next.topN = Number(e.target.value);
                      else {
                        delete next.topN;
                        delete next.other;
                      }
                      chart(next);
                    }}
                  />
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={c.other ?? false}
                    disabled={!c.topN}
                    onChange={(e) =>
                      chart({
                        ...c,
                        other: e.target.checked,
                      })
                    }
                  />{" "}
                  {t("Other од основните редици")}
                </label>
              </>
            )}
            {["scatter", "line"].includes(c.type) && (
              <label>
                {t("Над 1000 точки")}{" "}
                <select
                  value={c.reduction ?? "none"}
                  onChange={(e) =>
                    chart({
                      ...c,
                      reduction: e.target.value as ChartConfig["reduction"],
                    })
                  }
                >
                  <option value="none">{t("Побарај филтер/одлука")}</option>
                  <option value="sample">
                    {t("Означено display reduction")}
                  </option>
                </select>
              </label>
            )}
            <label>
              {t("Наслов на график")}{" "}
              <input
                maxLength={200}
                value={c.title}
                onChange={(e) =>
                  chart({
                    ...c,
                    title: e.target.value,
                  })
                }
              />
            </label>
            <label>
              {t("Единица на график")}{" "}
              <input
                maxLength={80}
                value={c.unit ?? ""}
                onChange={(e) =>
                  chart({
                    ...c,
                    unit: e.target.value,
                  })
                }
              />
            </label>
          </>
        )}
        {aggregation && (
          <>
            <label>
              {t("Агрегација")}{" "}
              <select
                value={aggregation.op}
                onChange={(e) => {
                  const op = e.target.value as Aggregation["op"];
                  setAggregation({
                    op,
                    ...(op !== "count"
                      ? {
                          columnId: numeric[0]?.id ?? "",
                        }
                      : {}),
                  });
                }}
              >
                {["count", "sum", "mean", "median", "min", "max", "stddev"].map(
                  (op) => (
                    <option
                      disabled={op !== "count" && !numeric.length}
                      key={op}
                      value={op}
                    >
                      {op}
                    </option>
                  ),
                )}
              </select>
            </label>
            <label>
              {t("Мерка за агрегација")}{" "}
              <select
                value={aggregation.columnId ?? ""}
                onChange={(e) =>
                  setAggregation({
                    op: aggregation.op,
                    ...(e.target.value
                      ? {
                          columnId: e.target.value,
                        }
                      : {}),
                  })
                }
              >
                {aggregation.op === "count" && (
                  <option value="">{t("Број на сите редици")}</option>
                )}
                {(aggregation.op === "count" ? dataset.columns : numeric).map(
                  (x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ),
                )}
              </select>
            </label>
          </>
        )}
        {draft.kind === "kpi" && (
          <label>
            {t("Единица KPI")}{" "}
            <input
              maxLength={80}
              value={draft.unit ?? ""}
              onChange={(e) =>
                change({
                  ...draft,
                  unit: e.target.value,
                })
              }
            />
          </label>
        )}
      </div>
      <p>
        {t(
          "Bar: категории и агрегација; line: подреден датум/број; scatter: валидни парови без агрегација; histogram: една бројчена колона. Count не бара бројчена мерка.",
        )}
      </p>
      {errors.length > 0 && (
        <ul role="alert">
          {errors.map((e, i) => (
            <li key={i}>
              {e.path}: {e.message}
            </li>
          ))}
        </ul>
      )}
      <div className="actions">
        <button
          disabled={!!errors.length}
          onClick={() => setPreview(structuredClone(draft))}
        >
          {t("Прегледај widget")}
        </button>
        <button onClick={onCancel}>{t("Откажи widget")}</button>
      </div>
      {preview && (
        <>
          <h4>{t("Преглед пред додавање")}</h4>
          {analysis.loading ? (
            <p role="status">
              {analysis.stage} · {analysis.progress}%{" "}
              <button onClick={analysis.cancel}>{t("Откажи пресметка")}</button>
            </p>
          ) : analysis.error ? (
            <p role="alert">
              {analysis.error}{" "}
              <button onClick={analysis.retry}>{t("Повтори")}</button>
            </p>
          ) : (
            <WidgetView
              widget={preview}
              result={analysis.data?.widgets[0]}
              dataset={dataset}
              indices={analysis.data?.indices ?? []}
            />
          )}
          <button
            className="primary"
            disabled={
              analysis.loading ||
              !!analysis.error ||
              !analysis.data ||
              !!analysis.data.widgets[0]?.error ||
              !!errors.length
            }
            onClick={() => onApply(preview)}
          >
            {t("Примени widget")}
          </button>
        </>
      )}
    </section>
  );
}
