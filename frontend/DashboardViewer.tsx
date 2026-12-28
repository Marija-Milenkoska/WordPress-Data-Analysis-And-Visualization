import { t, format } from "./i18n";
import React, { useEffect, useState } from "react";
import { api, assertDataset, assertDashboard, type Saved } from "./api";
import type { Dataset, DashboardConfig, Filter } from "./contracts";
import { useAnalysis } from "./use-analysis";
import FilterControls from "./FilterControls";
import WidgetView from "./WidgetView";
import { datasetCsv, downloadCsv } from "./export";
function Loaded({
  dataset,
  dashboard,
}: {
  dataset: Saved<Dataset>;
  dashboard: Saved<DashboardConfig>;
}) {
  const [filters, setFilters] = useState<Filter[]>(dashboard.data.filters);
  const analysis = useAnalysis(
    dataset.data,
    {
      filters,
      widgets: dashboard.data.widgets,
    },
    `dataset:${dataset.id}:1`,
  );
  return (
    <section className="ds-analysis ds-dashboard" aria-label={dashboard.title}>
      <h2>{dashboard.title}</h2>
      <p>{dashboard.data.description}</p>
      <p>
        {t(
          "Приватен преглед. Филтрите важат само за оваа инстанца и не ја менуваат зачуваната конфигурација.",
        )}
      </p>
      <FilterControls
        dataset={dataset.data}
        filters={filters}
        onChange={setFilters}
      />
      <div className="actions">
        <button onClick={() => setFilters(dashboard.data.filters)}>
          {t("Врати зачувани филтри")}
        </button>
        <button
          disabled={!analysis.data || analysis.loading}
          onClick={() =>
            downloadCsv(
              datasetCsv(dataset.data, analysis.data!.indices),
              dashboard.title + "-filtered-data",
            )
          }
        >
          {t("Извези филтрирани податоци (CSV)")}
        </button>
      </div>
      {analysis.loading ? (
        <p role="status">
          {analysis.stage} · {analysis.progress}%{" "}
          <button onClick={analysis.cancel}>{t("Откажи анализа")}</button>
        </p>
      ) : analysis.error ? (
        <p role="alert">
          {analysis.error}{" "}
          <button onClick={analysis.retry}>{t("Повтори анализа")}</button>
        </p>
      ) : (
        <>
          <p role="status">
            {analysis.data?.indices.length ?? 0} / {dataset.data.rows.length}{" "}
            {t("редици ·")} {filters.length} {t("филтри")}
          </p>
          <div className="ds-widget-grid">
            {dashboard.data.widgets.map((w) => (
              <article
                key={w.id}
                className={`panel ds-widget ${w.width === "half" ? "ds-half" : ""}`}
              >
                <h3>{w.title}</h3>
                <p>{w.description}</p>
                <WidgetView
                  widget={w}
                  dataset={dataset.data}
                  indices={analysis.data?.indices ?? []}
                  result={analysis.data?.widgets.find((r) => r.id === w.id)}
                />
              </article>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
export default function DashboardViewer({ id }: { id: number }) {
  const [loaded, setLoaded] = useState<{
    dataset: Saved<Dataset>;
    dashboard: Saved<DashboardConfig>;
  } | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    setLoaded(null);
    setError("");
    (async () => {
      const dashboard = await api<Saved<DashboardConfig>>(`dashboards/${id}`);
      const dataset = await api<Saved<Dataset>>(
        `datasets/${dashboard.data.datasetId}`,
      );
      assertDataset(dataset.data);
      assertDashboard(dashboard.data, dataset.data);
      if (current)
        setLoaded({
          dataset,
          dashboard,
        });
    })().catch((e) => {
      if (current) setError(e.message);
    });
    return () => {
      current = false;
    };
  }, [id, attempt]);
  if (error)
    return (
      <div role="alert">
        {error}
        <p>
          {t(
            "Потребна е активна WordPress сесија и дозвола за овој dashboard.",
          )}
        </p>
        <button onClick={() => setAttempt((n) => n + 1)}>
          {t("Повтори вчитување")}
        </button>
      </div>
    );
  return loaded ? (
    <Loaded {...loaded} />
  ) : (
    <p role="status">{t("Се вчитува приватниот dashboard…")}</p>
  );
}
