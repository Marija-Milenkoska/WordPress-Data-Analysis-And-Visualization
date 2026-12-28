import { t, format } from "./i18n";
import React, { useEffect, useRef, useState } from "react";
import type { Dataset, DashboardConfig, Widget, Filter } from "./contracts";
import {
  api,
  assertDashboard,
  ApiError,
  CreateIdentity,
  type Saved,
} from "./api";
import { useAnalysis } from "./use-analysis";
import WidgetEditor, { newWidget, widgetId } from "./WidgetEditor";
import WidgetView from "./WidgetView";
import FilterControls from "./FilterControls";
import "./analysis.css";
import "./dashboard.css";
import { datasetCsv, downloadCsv } from "./export";
export default function DashboardEditor({
  dataset,
  initial,
  onDirty,
  onSaved,
}: {
  dataset: Saved<Dataset>;
  initial: Saved<DashboardConfig> | null;
  onDirty: (dirty: boolean) => void;
  onSaved: (s: Saved<DashboardConfig>) => void;
}) {
  const [saved, setSaved] = useState(initial);
  const [config, setConfig] = useState<DashboardConfig>(
    initial?.data ?? {
      configVersion: 1,
      title: dataset.title.slice(0, 180) + " — dashboard",
      datasetId: dataset.id,
      datasetRevision: 1,
      widgets: [newWidget()],
      filters: [],
    },
  );
  const [baseline, setBaseline] = useState(
    initial ? JSON.stringify(initial.data) : "",
  );
  const [editing, setEditing] = useState<Widget | null>(null),
    [saving, setSaving] = useState(false),
    [error, setError] = useState(""),
    [conflict, setConflict] = useState(false),
    [status, setStatus] = useState("");
  const [viewer, setViewer] = useState(false),
    [runtime, setRuntime] = useState<Filter[]>(config.filters);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const createIdentity = useRef(new CreateIdentity());
  const dirty = JSON.stringify(config) !== baseline || editing !== null;
  useEffect(() => {
    onDirty(dirty);
  }, [dirty, onDirty]);
  const filters = viewer ? runtime : config.filters;
  const analysis = useAnalysis(
    dataset.data,
    {
      filters,
      widgets: config.widgets,
    },
    `dataset:${dataset.id}:1`,
  );
  function update(next: DashboardConfig) {
    setConfig(next);
    setError("");
    setStatus("");
  }
  async function save(copy = false) {
    setSaving(true);
    setError("");
    setStatus("");
    try {
      assertDashboard(config, dataset.data);
      const body = copy
        ? {
            ...config,
            title: config.title.slice(0, 190) + t(" — копија"),
          }
        : config;
      const result = await api<Saved<DashboardConfig>>(
        !copy && saved ? `dashboards/${saved.id}` : "dashboards",
        !copy && saved ? "PUT" : "POST",
        !copy && saved
          ? {
              ...body,
              revision: saved.revision,
            }
          : body,
        !copy && saved ? undefined : createIdentity.current.for(body),
      );
      setSaved(result);
      setConfig(result.data);
      setBaseline(JSON.stringify(result.data));
      setConflict(false);
      setStatus(t("Зачувано приватно."));
      onSaved(result);
      createIdentity.current.reset();
    } catch (e) {
      setError((e as Error).message);
      setConflict(e instanceof ApiError && e.code === "conflict");
    } finally {
      setSaving(false);
    }
  }
  async function reload() {
    if (!saved) return;
    setSaving(true);
    try {
      const fresh = await api<Saved<DashboardConfig>>(`dashboards/${saved.id}`);
      assertDashboard(fresh.data, dataset.data);
      setConfig(fresh.data);
      setSaved(fresh);
      setBaseline(JSON.stringify(fresh.data));
      setRuntime(fresh.data.filters);
      setConflict(false);
      setError("");
      setStatus(t("Вчитана е серверската верзија."));
      onSaved(fresh);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  function move(index: number, delta: number) {
    const widgets = [...config.widgets];
    [widgets[index], widgets[index + delta]] = [
      widgets[index + delta],
      widgets[index],
    ];
    update({
      ...config,
      widgets,
    });
  }
  return (
    <section
      className="ds-analysis ds-dashboard"
      aria-label={t("Dashboard editor")}
    >
      <div className="panel">
        <h2>{viewer ? t("Преглед на dashboard") : "Dashboard editor"}</h2>
        <p role="status">
          {saving
            ? t("Се зачувува…")
            : error
              ? t("Зачувувањето не успеа")
              : dirty
                ? t("Незачувани промени")
                : status || t("Зачувано")}{" "}
          ·{" "}
          {saved
            ? `#${saved.id} · revision ${saved.revision}`
            : t("Нов dashboard")}{" "}
          {t("· dataset #")} {dataset.id}
        </p>
        {error && (
          <p role="alert" className="ds-error">
            {error}
          </p>
        )}
        {conflict && (
          <div className="ds-confirm">
            <p>
              {t(
                "Друг таб ја променил серверската верзија. Твоите промени се задржани локално.",
              )}
            </p>
            <button disabled={saving} onClick={() => void reload()}>
              {t("Вчитај серверска верзија (отфрли локални промени)")}
            </button>
            <button disabled={saving} onClick={() => void save(true)}>
              {t("Зачувај како копија")}
            </button>
          </div>
        )}
        <div className="actions">
          <button
            disabled={!analysis.data || analysis.loading}
            onClick={() =>
              downloadCsv(
                datasetCsv(dataset.data, analysis.data!.indices),
                config.title + "-filtered-data",
              )
            }
          >
            {t("Извези филтрирани податоци (CSV)")}
          </button>
          <button
            disabled={saving || !!editing}
            onClick={() => {
              setViewer(!viewer);
              setRuntime(config.filters);
            }}
          >
            {viewer ? t("Назад во editor") : t("Преглед без уредување")}
          </button>
          {!viewer && (
            <>
              <button
                className="primary"
                disabled={saving || !!editing || !dirty}
                onClick={() => void save()}
              >
                {t("Зачувај dashboard")}
              </button>
              <button
                disabled={saving || !!editing || config.widgets.length >= 10}
                onClick={() => setEditing(newWidget())}
              >
                {t("Додај widget")}
              </button>
            </>
          )}
        </div>
        {!viewer && (
          <fieldset disabled={saving || !!editing} className="ds-controls">
            <label>
              {t("Наслов на dashboard")}{" "}
              <input
                maxLength={200}
                value={config.title}
                onChange={(e) =>
                  update({
                    ...config,
                    title: e.target.value,
                  })
                }
              />
            </label>
            <label>
              {t("Опис на dashboard")}{" "}
              <textarea
                maxLength={2000}
                value={config.description ?? ""}
                onChange={(e) =>
                  update({
                    ...config,
                    description: e.target.value,
                  })
                }
              />
            </label>
          </fieldset>
        )}
        <h3>{config.title}</h3>
        <p>{config.description}</p>
        <p>
          {viewer
            ? t("Овие runtime филтри не ги менуваат зачуваните defaults.")
            : t(
                "Global филтрите се зачувуваат како defaults и важат за сите widgets.",
              )}
        </p>
        <fieldset disabled={saving || !!editing}>
          <legend>{t("Global филтри")}</legend>
          <FilterControls
            dataset={dataset.data}
            filters={filters}
            onChange={(f) =>
              viewer
                ? setRuntime(f)
                : update({
                    ...config,
                    filters: f,
                  })
            }
          />
        </fieldset>
      </div>
      {editing && (
        <WidgetEditor
          key={editing.id}
          dataset={dataset.data}
          initial={editing}
          filters={config.filters}
          onCancel={() => setEditing(null)}
          onApply={(w) => {
            const exists = config.widgets.some((x) => x.id === w.id);
            update({
              ...config,
              widgets: exists
                ? config.widgets.map((x) => (x.id === w.id ? w : x))
                : [...config.widgets, w],
            });
            setEditing(null);
          }}
        />
      )}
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
          <p>
            {analysis.data?.indices.length ?? 0} / {dataset.data.rows.length}{" "}
            {t("редици ·")} {filters.length} {t("global филтри ·")}{" "}
            {config.widgets.length} {t("/10 widgets")}
          </p>
          <div className="ds-widget-grid">
            {config.widgets.map((w, i) => (
              <article
                className={`panel ds-widget ${w.width === "half" ? "ds-half" : ""}`}
                key={w.id}
              >
                <h3>{w.title}</h3>
                <p>{w.description}</p>
                <p>
                  {analysis.data?.indices.length ?? 0} {t("редици ·")}{" "}
                  {filters.length} {t("global филтри")}
                </p>
                {!viewer && (
                  <div className="actions">
                    <button
                      disabled={saving || !!editing}
                      onClick={() => setEditing(structuredClone(w))}
                    >
                      {t("Уреди")} {i + 1}
                    </button>
                    <button
                      disabled={
                        saving || !!editing || config.widgets.length >= 10
                      }
                      onClick={() =>
                        update({
                          ...config,
                          widgets: [
                            ...config.widgets,
                            {
                              ...structuredClone(w),
                              id: widgetId(),
                              title: w.title.slice(0, 190) + t(" — копија"),
                            },
                          ],
                        })
                      }
                    >
                      {t("Дуплирај")} {i + 1}
                    </button>
                    <button
                      aria-label={format("Помести widget %1$s нагоре", i + 1)}
                      disabled={i === 0 || saving || !!editing}
                      onClick={() => move(i, -1)}
                    >
                      ↑
                    </button>
                    <button
                      aria-label={format("Помести widget %1$s надолу", i + 1)}
                      disabled={
                        i === config.widgets.length - 1 || saving || !!editing
                      }
                      onClick={() => move(i, 1)}
                    >
                      ↓
                    </button>
                    <button
                      disabled={
                        config.widgets.length === 1 || saving || !!editing
                      }
                      onClick={() => setPendingDelete(w.id)}
                    >
                      {t("Отстрани")} {i + 1}
                    </button>
                  </div>
                )}
                {pendingDelete === w.id && (
                  <div className="ds-confirm">
                    <p>
                      {t(
                        "Отстрани го widget-от од оваа конфигурација? Dataset останува зачуван.",
                      )}
                    </p>
                    <button
                      onClick={() => {
                        update({
                          ...config,
                          widgets: config.widgets.filter((x) => x.id !== w.id),
                        });
                        setPendingDelete(null);
                      }}
                    >
                      {t("Потврди отстранување widget")}
                    </button>
                    <button onClick={() => setPendingDelete(null)}>
                      {t("Откажи отстранување")}
                    </button>
                  </div>
                )}
                <WidgetView
                  widget={w}
                  result={analysis.data?.widgets.find((x) => x.id === w.id)}
                  dataset={dataset.data}
                  indices={analysis.data?.indices ?? []}
                />
              </article>
            ))}
          </div>
        </>
      )}
      {saved && (
        <div>
          {t("Shortcode:")}{" "}
          <code>
            {t('[datascope_dashboard id="')} {saved.id}"]
          </code>
          .
          <button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(
                  `[datascope_dashboard id="${saved.id}"]`,
                );
                setStatus(t("Shortcode е копиран."));
              } catch {
                setStatus(
                  t("Избери го прикажаниот shortcode и копирај со Ctrl+C."),
                );
              }
            }}
          >
            {t("Копирај shortcode")}
          </button>
          <p>
            {t(
              "Вметни го во Shortcode блок на WordPress страница. Само овластен корисник може да ги види податоците.",
            )}
          </p>
        </div>
      )}
    </section>
  );
}
