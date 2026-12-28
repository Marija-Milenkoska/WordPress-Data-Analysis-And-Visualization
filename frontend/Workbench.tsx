import { t, format, getMessages, getLanguage } from "./i18n";
import React, { lazy, Suspense, useEffect, useRef, useState } from "react";
import { __ } from "@wordpress/i18n";
const Prototype = lazy(() => import("./Prototype"));
import AnalysisPanel from "./AnalysisPanel";
const DashboardEditor = lazy(() => import("./DashboardEditor"));
import { type Dataset, type DashboardConfig } from "./contracts";
import {
  type RawTable,
  type Format,
  type Conversion,
  LIMITS,
  suggestFormat,
} from "./import";
import {
  api,
  assertDataset,
  assertDashboard,
  type Metadata,
  type Saved,
  CreateIdentity,
  ApiError,
} from "./api";
export default function Workbench() {
  const [editorOpen, setEditorOpen] = useState(false);
  const [dashboardDirty, setDashboardDirty] = useState(false);
  const [search, setSearch] = useState(""),
    [sort, setSort] = useState("newest");
  const [dependencies, setDependencies] = useState<
    {
      id: number;
      title: string;
    }[]
  >([]);
  const createIdentity = useRef(new CreateIdentity());
  const [previewKey, setPreviewKey] = useState(0);
  const [importProgress, setImportProgress] = useState(0);
  const [view, setView] = useState<
    "library" | "import" | "preview" | "prototype"
  >("library");
  const [kind, setKind] = useState<"datasets" | "dashboards">("datasets");
  const [listLoading, setListLoading] = useState(Boolean(window.DataScopeWP));
  const [items, setItems] = useState<Metadata[]>([]),
    [page, setPage] = useState(1),
    [total, setTotal] = useState(0);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const [file, setFile] = useState<File | null>(null),
    [delimiter, setDelimiter] = useState(","),
    [raw, setRaw] = useState<RawTable | null>(null);
  const [formats, setFormats] = useState<Format[]>([]),
    [acceptedHeaders, setAcceptedHeaders] = useState(false);
  const [conversion, setConversion] = useState<Conversion | null>(null),
    [acceptNull, setAcceptNull] = useState(false);
  const [dataset, setDataset] = useState<Dataset | null>(null),
    [saved, setSaved] = useState<Saved<Dataset> | null>(null);
  const [dashboard, setDashboard] = useState<Saved<DashboardConfig> | null>(
    null,
  );
  const [title, setTitle] = useState(""),
    [dirty, setDirty] = useState(false),
    [remove, setRemove] = useState<Metadata | null>(null),
    [rename, setRename] = useState("");
  const worker = useRef<Worker | null>(null),
    job = useRef(0),
    reading = useRef(0),
    dialog = useRef<HTMLDialogElement | null>(null);
  useEffect(
    () => () => {
      job.current++;
      reading.current++;
      worker.current?.terminate();
    },
    [],
  );
  useEffect(() => {
    const fn = (e: BeforeUnloadEvent) => {
      if (dirty || dashboardDirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", fn);
    return () => window.removeEventListener("beforeunload", fn);
  }, [dirty, dashboardDirty]);
  useEffect(() => {
    if (remove) dialog.current?.showModal();
    else dialog.current?.close();
  }, [remove]);
  const listGeneration = useRef(0);
  async function refresh(nextPage = page, nextKind = kind) {
    if (!window.DataScopeWP) return;
    const generation = ++listGeneration.current;
    setListLoading(true);
    try {
      const result = await api<{
        items: Metadata[];
        total: number;
      }>(
        `${nextKind}?page=${nextPage}&per_page=10&search=${encodeURIComponent(search)}&sort=${sort}`,
      );
      if (generation === listGeneration.current) {
        setItems(result.items);
        setTotal(result.total);
      }
    } catch (e) {
      if (generation === listGeneration.current) setError((e as Error).message);
    } finally {
      if (generation === listGeneration.current) setListLoading(false);
    }
  }
  useEffect(() => {
    setItems([]);
    void refresh(page, kind);
    return () => {
      listGeneration.current++;
    };
  }, [page, kind, search, sort]);
  function cancel() {
    reading.current++;
    job.current++;
    worker.current?.terminate();
    worker.current = null;
    setBusy(false);
    setMessage(t("Обработката е откажана. Изворната датотека е непроменета."));
  }
  function task(kind: "parse" | "convert", payload: Record<string, unknown>) {
    worker.current?.terminate();
    const id = ++job.current;
    const w = new Worker(new URL("./import.worker.ts", import.meta.url), {
      type: "module",
    });
    worker.current = w;
    setBusy(true);
    setError("");
    setMessage("");
    w.onmessage = (e) => {
      if (e.data.id !== job.current) return;
      if (e.data.type === "progress") {
        setImportProgress(e.data.progress);
        return;
      }
      setBusy(false);
      w.terminate();
      worker.current = null;
      if (e.data.error) {
        setError(e.data.error.message ?? e.data.error);
        return;
      }
      if (e.data.kind === "parse") {
        const value = e.data.result as RawTable;
        setRaw(value);
        setFormats(
          value.headers.map((_, i) =>
            suggestFormat(value.rows.map((r) => r[i])),
          ),
        );
        setAcceptedHeaders(!value.duplicateHeaders);
        setDirty(true);
      } else {
        setConversion(e.data.result);
        setAcceptNull(false);
      }
    };
    w.onerror = () => {
      if (id !== job.current) return;
      setBusy(false);
      setError(t("Обработката не успеа. Повтори го внесот."));
      w.terminate();
      worker.current = null;
    };
    setImportProgress(0);
    w.postMessage(
      {
        messages: getMessages(),
        language: getLanguage(),
        id,
        kind,
        ...payload,
      },
      payload.bytes instanceof ArrayBuffer ? [payload.bytes] : [],
    );
  }
  async function choose(next?: File, separator = delimiter) {
    if (!next) return;
    if (
      (dirty || dashboardDirty) &&
      !window.confirm(
        t("Има незачувани промени. Внеси нова датотека и отфрли ги?"),
      )
    )
      return;
    cancel();
    setError("");
    setMessage("");
    setRaw(null);
    setConversion(null);
    setDataset(null);
    setSaved(null);
    setDashboard(null);
    setFile(next);
    setTitle(next.name.replace(/\.csv$/i, ""));
    setView("import");
    if (next.size > LIMITS.bytes) {
      setError(t("Избери CSV до 5 MiB."));
      setFile(null);
      return;
    }
    const generation = ++reading.current;
    setBusy(true);
    try {
      const bytes = await next.arrayBuffer();
      if (generation !== reading.current) return;
      task("parse", {
        bytes,
        delimiter: separator,
      });
    } catch {
      if (generation === reading.current) {
        setBusy(false);
        setError(t("Датотеката не може да се прочита. Избери ја повторно."));
      }
    }
  }
  function changeFormat(index: number, key: keyof Format, value: string) {
    setFormats((prev) =>
      prev.map((f, i) =>
        i === index
          ? {
              ...f,
              [key]: value,
            }
          : f,
      ),
    );
    setConversion(null);
    setAcceptNull(false);
    setDirty(true);
  }
  async function action(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
      if (e instanceof ApiError) setDependencies(e.dependencies);
    } finally {
      setBusy(false);
    }
  }
  function confirmConversion() {
    if (!conversion || (conversion.invalidCount && !acceptNull)) return;
    assertDataset(conversion.dataset);
    setDataset(conversion.dataset);
    setPreviewKey((k) => k + 1);
    setDashboard(null);
    setEditorOpen(false);
    setDashboardDirty(false);
    createIdentity.current.reset();
    setSaved(null);
    setView("preview");
    setDirty(true);
    setMessage(t("Типовите се потврдени. Податоците сè уште се локални."));
  }
  async function saveDataset() {
    if (!dataset) return;
    assertDataset(dataset);
    const result = await api<Saved<Dataset>>(
      "datasets",
      "POST",
      dataset,
      createIdentity.current.for(dataset),
    );
    setSaved(result);
    setDataset(result.data);
    setDirty(false);
    createIdentity.current.reset();
    setMessage(t("Dataset е зачуван приватно во WordPress."));
    await refresh();
  }
  async function open(item: Metadata) {
    if (
      (dirty || dashboardDirty) &&
      !window.confirm(
        t("Има незачувани промени. Отвори друг запис и отфрли ги?"),
      )
    )
      return;
    if (kind === "datasets") {
      const result = await api<Saved<Dataset>>(`datasets/${item.id}`);
      assertDataset(result.data);
      setDataset(result.data);
      setSaved(result);
      setDashboard(null);
      setEditorOpen(false);
    } else {
      const dash = await api<Saved<DashboardConfig>>(`dashboards/${item.id}`);
      const result = await api<Saved<Dataset>>(
        `datasets/${dash.data.datasetId}`,
      );
      assertDataset(result.data);
      assertDashboard(dash.data, result.data);
      setDataset(result.data);
      setSaved(result);
      setDashboard(dash);
      setEditorOpen(true);
    }
    setDirty(false);
    setDashboardDirty(false);
    setPreviewKey((k) => k + 1);
    setRaw(null);
    setConversion(null);
    setRename("");
    setView("preview");
  }
  async function createDashboard() {
    if (!saved) return;
    setDashboard(null);
    setEditorOpen(true);
    setPreviewKey((k) => k + 1);
  }
  if (view === "prototype")
    return (
      <>
        <div className="milestone-nav">
          <button onClick={() => setView("library")}>
            {t("← Приватни datasets")}
          </button>
          <span>{t("Прототип T01–T05 · одделни демонстрациски податоци")}</span>
        </div>
        <Suspense fallback={<p>{t("Се вчитува прототипот…")}</p>}>
          <Prototype />
        </Suspense>
      </>
    );
  return (
    <div className="ds-app">
      <aside className="ds-sidebar">
        <a className="brand" href="#">
          <span className="brand-symbol">▥</span> {t("DataScope")}{" "}
          <small>{t("WP")}</small>
        </a>
        <div className="workspace">
          {t("РАБОТЕН ПРОСТОР")}
          <strong>{t("Приватна библиотека")}</strong>
        </div>
        <nav aria-label={t("Работен простор")}>
          <button
            disabled={busy}
            className={view === "library" ? "active" : ""}
            onClick={() => {
              setView("library");
              void refresh();
            }}
          >
            {t("Зачувани податоци")}
          </button>
          <button
            disabled={busy}
            className={view === "import" ? "active" : ""}
            onClick={() => setView("import")}
          >
            {t("Внеси CSV")}
          </button>
          <button
            disabled={!dataset || busy}
            onClick={() => setView("preview")}
          >
            {t("Преглед на dataset")}
          </button>
          <button
            disabled={busy}
            onClick={() => {
              if (
                !dashboardDirty ||
                window.confirm(
                  t("Отфрли го незачуваниот dashboard и отвори прототип?"),
                )
              ) {
                setDashboardDirty(false);
                setView("prototype");
              }
            }}
          >
            {t("UX прототип")}
          </button>
        </nav>
        <div className="sidebar-bottom">
          <span className="version-tag">{t("0.6 / RELEASE CANDIDATE")}</span>
          <p>{t("Податоците се испраќаат само по Зачувај.")}</p>
        </div>
      </aside>
      <div className="ds-content">
        <header className="topbar">
          <span>
            {t("DataScope /")}{" "}
            {t(
              view === "library"
                ? t("Библиотека")
                : view === "import"
                  ? t("Внес и типови")
                  : t("Преглед"),
            )}
          </span>
          {dirty && <span className="badge">{t("Незачувани промени")}</span>}
        </header>
        <main>
          <h1>
            {t(
              view === "library"
                ? t("Твоите datasets")
                : view === "import"
                  ? t("Од CSV до точни податоци")
                  : t("Преглед на податоци"),
            )}
          </h1>
          <p>
            {t(
              "Приватни снимки со потврдени типови. Оригиналниот CSV останува на твојот уред.",
            )}
          </p>
          {error && (
            <div role="alert" className="alert">
              <strong>{t("Потребна е проверка")}</strong>
              <p>{error}</p>
              <button onClick={() => setError("")}>
                {t("Затвори порака")}
              </button>
            </div>
          )}
          {message && (
            <p role="status" className="success">
              {message}
            </p>
          )}
          {busy && (
            <p role="status">
              {t("Обработка…")}{" "}
              {worker.current ? `${Math.round(importProgress)}%` : ""}
            </p>
          )}
          {view === "library" && (
            <section className="panel">
              <div className="actions">
                <button
                  disabled={busy}
                  onClick={() => {
                    setKind("datasets");
                    setPage(1);
                  }}
                  aria-pressed={kind === "datasets"}
                >
                  {t("Datasets")}
                </button>
                <button
                  disabled={busy}
                  onClick={() => {
                    setKind("dashboards");
                    setPage(1);
                  }}
                  aria-pressed={kind === "dashboards"}
                >
                  {t("Dashboards")}
                </button>
                <button disabled={busy} onClick={() => void refresh()}>
                  {t("Освежи")}
                </button>
              </div>
              {!window.DataScopeWP && (
                <p>
                  {t(
                    "Локален дизајн-преглед. Отвори го plugin-от во WordPress за приватно зачувување.",
                  )}
                </p>
              )}
              <div className="actions">
                <label>
                  {t("Пребарај по име")}{" "}
                  <input
                    value={search}
                    maxLength={200}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setPage(1);
                    }}
                  />
                </label>
                <label>
                  {t("Сортирање")}{" "}
                  <select
                    value={sort}
                    onChange={(e) => {
                      setSort(e.target.value);
                      setPage(1);
                    }}
                  >
                    <option value="newest">{t("Најнови")}</option>
                    <option value="oldest">{t("Најстари")}</option>
                    <option value="title">{t("По име")}</option>
                    <option value="updated">{t("Последно изменети")}</option>
                  </select>
                </label>
              </div>
              {listLoading ? (
                <p role="status">{t("Се вчитува приватната библиотека…")}</p>
              ) : !items.length ? (
                <div className="empty">
                  <h2>{t("Нема зачувани записи")}</h2>
                  <button className="primary" onClick={() => setView("import")}>
                    {t("Внеси прв CSV")}
                  </button>
                </div>
              ) : (
                items.map((item) => (
                  <article className="dataset" key={item.id}>
                    <div>
                      <h3>{item.title}</h3>
                      <p>
                        #{item.id} {t("· revision")} {item.revision} ·{" "}
                        {(item.bytes / 1024).toFixed(1)} {t("KiB")}
                      </p>
                    </div>
                    <button
                      disabled={busy}
                      onClick={() => void action(() => open(item))}
                    >
                      {t("Отвори")}
                    </button>
                    <button
                      disabled={busy}
                      className="danger"
                      onClick={() => {
                        setError("");
                        setDependencies([]);
                        setRemove(item);
                      }}
                    >
                      {t("Избриши")}
                    </button>
                  </article>
                ))
              )}
              <div className="actions">
                <button
                  disabled={page === 1 || busy}
                  onClick={() => setPage((p) => p - 1)}
                >
                  {t("Претходна")}
                </button>
                <span>
                  {page} / {Math.max(1, Math.ceil(total / 10))} · {total}{" "}
                  {t("записи")}
                </span>
                <button
                  disabled={page * 10 >= total || busy}
                  onClick={() => setPage((p) => p + 1)}
                >
                  {t("Следна")}
                </button>
              </div>
            </section>
          )}
          {view === "import" && (
            <>
              <section className="panel">
                <label>
                  {t("Разделувач")}
                  <select
                    value={delimiter}
                    disabled={busy}
                    onChange={(e) => {
                      setDelimiter(e.target.value);
                      setRaw(null);
                      setConversion(null);
                    }}
                  >
                    <option value=",">{t("Comma (,)")}</option>
                    <option value=";">{t("Semicolon (;)")}</option>
                    <option value={"\t"}>{t("Tab")}</option>
                  </select>
                </label>
                <div
                  className="dropzone"
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (!busy) void choose(e.dataTransfer.files[0]);
                  }}
                >
                  <h2>{t("Повлечи CSV или избери датотека")}</h2>
                  <p>
                    {t("UTF-8 / BOM · 5 MiB · 10.000")} {t("редици")} · 30{" "}
                    {t("колони")}
                  </p>
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    aria-label={t("Избери CSV")}
                    disabled={busy}
                    onChange={(e) => {
                      void choose(e.target.files?.[0]);
                      e.target.value = "";
                    }}
                  />
                </div>
                <div className="actions">
                  <button
                    disabled={busy}
                    onClick={() => {
                      setDelimiter(";");
                      void choose(
                        new File(
                          [
                            "\u041A\u043E\u0434;\u0414\u0430\u0442\u0443\u043C;\u041F\u0440\u043E\u0434\u0430\u0436\u0431\u0430;\u0410\u043A\u0442\u0438\u0432\u0435\u043D\n00123;01/02/2024;1.234,56;true\n00456;02/02/2024;240,00;false\n00789;03/02/2024;;true",
                          ],
                          "primer.csv",
                          {
                            type: "text/csv",
                          },
                        ),
                        ";",
                      );
                    }}
                  >
                    {t("Пример со semicolon")}
                  </button>
                  {file && (
                    <button disabled={busy} onClick={() => void choose(file)}>
                      {t("Прочитај повторно со избраниот разделувач")}
                    </button>
                  )}
                  {busy && (
                    <button onClick={cancel}>{t("Откажи обработка")}</button>
                  )}
                </div>
                <p>{file?.name}</p>
              </section>
              {raw && (
                <section className="panel">
                  <h2>{t("Потврди имиња и типови")}</h2>
                  <p>
                    {raw.rows.length} {t("редици")} · {raw.headers.length}{" "}
                    {t("колони")} .{" "}
                    {t(
                      "Празните клетки стануваат null; нулата останува број. Двосмислени датуми остануваат text додека не избереш формат.",
                    )}
                  </p>
                  <label>
                    {t("Наслов на dataset")}
                    <input
                      value={title}
                      disabled={busy}
                      onChange={(e) => {
                        setTitle(e.target.value);
                        setConversion(null);
                      }}
                      maxLength={200}
                    />
                  </label>
                  {raw.duplicateHeaders && (
                    <div className="alert">
                      <p>
                        {t("Дуплирани имиња. Предлог:")}{" "}
                        {raw.proposedHeaders.join(", ")}
                      </p>
                      <label>
                        <input
                          type="checkbox"
                          disabled={busy}
                          checked={acceptedHeaders}
                          onChange={(e) => {
                            setAcceptedHeaders(e.target.checked);
                            setConversion(null);
                          }}
                        />
                        {t("Ги потврдувам уникатните имиња")}
                      </label>
                    </div>
                  )}
                  <div
                    className="table-scroll"
                    tabIndex={0}
                    role="region"
                    aria-label={t("Табела со хоризонтално скролање")}
                  >
                    <table>
                      <caption>
                        {t("Типови по колона · примерите се изворни вредности")}
                      </caption>
                      <thead>
                        <tr>
                          <th>{t("Колона / стабилен ID")}</th>
                          <th>{t("Примери")}</th>
                          <th>{t("Тип")}</th>
                          <th>{t("Формат")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {formats.map((f, i) => (
                          <tr key={i}>
                            <td>
                              {raw.proposedHeaders[i]}
                              <br />
                              <code>
                                {t("c_")} {i + 1}
                              </code>
                            </td>
                            <td>
                              {raw.rows.slice(0, 3).map((r, n) => (
                                <div key={n}>
                                  <code>{r[i] || "∅"}</code>
                                </div>
                              ))}
                            </td>
                            <td>
                              <select
                                aria-label={format(
                                  "Тип %1$s",
                                  raw.proposedHeaders[i],
                                )}
                                value={f.type}
                                disabled={busy}
                                onChange={(e) =>
                                  changeFormat(i, "type", e.target.value)
                                }
                              >
                                {[
                                  "text",
                                  "category",
                                  "number",
                                  "date",
                                  "boolean",
                                ].map((type) => (
                                  <option key={type}>{type}</option>
                                ))}
                              </select>
                            </td>
                            <td>
                              {f.type === "number" && (
                                <>
                                  <label>
                                    {t("Децимален")}
                                    <select
                                      disabled={busy}
                                      aria-label={format(
                                        "Децимален %1$s",
                                        raw.proposedHeaders[i],
                                      )}
                                      value={f.decimal}
                                      onChange={(e) =>
                                        changeFormat(
                                          i,
                                          "decimal",
                                          e.target.value,
                                        )
                                      }
                                    >
                                      <option value=".">.</option>
                                      <option value=",">,</option>
                                    </select>
                                  </label>
                                  <label>
                                    {t("Илјадарски")}
                                    <select
                                      disabled={busy}
                                      aria-label={format(
                                        "Илјадарски %1$s",
                                        raw.proposedHeaders[i],
                                      )}
                                      value={f.thousands}
                                      onChange={(e) =>
                                        changeFormat(
                                          i,
                                          "thousands",
                                          e.target.value,
                                        )
                                      }
                                    >
                                      <option value="">{t("Нема")}</option>
                                      <option value=".">.</option>
                                      <option value=",">,</option>
                                      <option value=" ">
                                        {t("Празно место")}
                                      </option>
                                    </select>
                                  </label>
                                </>
                              )}
                              {f.type === "date" && (
                                <select
                                  disabled={busy}
                                  aria-label={format(
                                    "Датум формат %1$s",
                                    raw.proposedHeaders[i],
                                  )}
                                  value={f.dateFormat}
                                  onChange={(e) =>
                                    changeFormat(
                                      i,
                                      "dateFormat",
                                      e.target.value,
                                    )
                                  }
                                >
                                  <option value="ISO">{t("YYYY-MM-DD")}</option>
                                  <option value="DMY">{t("DD/MM/YYYY")}</option>
                                  <option value="MDY">{t("MM/DD/YYYY")}</option>
                                </select>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <button
                    className="primary"
                    disabled={busy || !acceptedHeaders || !title.trim()}
                    onClick={() =>
                      task("convert", {
                        raw,
                        formats,
                        title,
                        acceptHeaders: acceptedHeaders,
                      })
                    }
                  >
                    {t("Провери конверзија")}
                  </button>
                  {conversion && (
                    <section>
                      <h3>{t("Резултат од конверзија")}</h3>
                      <p>
                        {t("Празни:")} {conversion.missingCount} ·{" "}
                        {t("Невалидни:")} {conversion.invalidCount}
                      </p>
                      {conversion.issues.length > 0 && (
                        <>
                          <ul>
                            {conversion.issues.slice(0, 10).map((issue, i) => (
                              <li key={i}>
                                {t("Запис")} {issue.row}, {issue.column}: “
                                {issue.value}” — {issue.reason}
                              </li>
                            ))}
                          </ul>
                          <p>
                            {t(
                              "Прикажани се првите 10 грешки; бројот погоре ги опфаќа сите.",
                            )}
                          </p>
                          <label>
                            <input
                              type="checkbox"
                              checked={acceptNull}
                              onChange={(e) => setAcceptNull(e.target.checked)}
                            />
                            {t(
                              "Експлицитно потврдувам замена на невалидните вредности со null:",
                            )}{" "}
                            {conversion.invalidCount}
                          </label>
                        </>
                      )}
                      <p>
                        {t(
                          "Промени ги типовите за да ги поправиш грешките или потврди го резултатот.",
                        )}
                      </p>
                      <button
                        disabled={
                          busy || (conversion.invalidCount > 0 && !acceptNull)
                        }
                        onClick={() => {
                          try {
                            confirmConversion();
                          } catch (e) {
                            setError((e as Error).message);
                          }
                        }}
                      >
                        {t("Потврди типови и продолжи")}
                      </button>
                    </section>
                  )}
                </section>
              )}
            </>
          )}
          {dataset && (
            <div hidden={view !== "preview"}>
              <section className="panel">
                <h2>{dashboard?.title ?? dataset.title}</h2>
                <p>
                  {saved
                    ? `${t("Зачувано приватно")} · #${saved.id} · revision ${saved.revision}`
                    : t("Локална снимка · сè уште не е испратена")}
                </p>
                <p>
                  {dataset.rows.length} {t("редици")} · {dataset.columns.length}{" "}
                  {t("колони")}
                </p>
                <div className="actions">
                  {!saved ? (
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={() => void action(saveDataset)}
                    >
                      {t("Зачувај dataset во WordPress")}
                    </button>
                  ) : (
                    <>
                      <button
                        disabled={busy}
                        onClick={() =>
                          void action(async () => {
                            if (
                              dashboardDirty &&
                              !window.confirm(
                                t(
                                  "Повторното читање ќе ги отфрли незачуваните dashboard промени. Продолжи?",
                                ),
                              )
                            )
                              return;
                            const fresh = await api<Saved<Dataset>>(
                              `datasets/${saved.id}`,
                            );
                            assertDataset(fresh.data);
                            setSaved(fresh);
                            setDataset(fresh.data);
                            setPreviewKey((k) => k + 1);
                            setRaw(null);
                            setMessage(
                              t("Dataset е повторно прочитан од WordPress."),
                            );
                          })
                        }
                      >
                        {t("Прочитај повторно")}
                      </button>
                      <button
                        disabled={busy || editorOpen}
                        onClick={() => void action(createDashboard)}
                      >
                        {t("Создај dashboard")}
                      </button>
                    </>
                  )}
                </div>
              </section>
              {saved && !editorOpen && (
                <section className="panel">
                  <h3>{t("Промени наслов")}</h3>
                  <p>
                    {t(
                      "Податоците и типовите се непроменлива снимка. Подготовката подолу се зачувува како нов dataset.",
                    )}
                  </p>
                  <label>
                    {t("Нов наслов")}
                    <input
                      maxLength={200}
                      value={rename}
                      onChange={(e) => setRename(e.target.value)}
                    />
                  </label>
                  <button
                    disabled={busy || !rename.trim()}
                    onClick={() =>
                      void action(async () => {
                        if (dashboard) {
                          const body = {
                            ...dashboard.data,
                            title: rename,
                            revision: dashboard.revision,
                          };
                          assertDashboard(dashboard.data, dataset);
                          const result = await api<Saved<DashboardConfig>>(
                            `dashboards/${dashboard.id}`,
                            "PUT",
                            body,
                          );
                          setDashboard(result);
                        } else {
                          const result = await api<Saved<Dataset>>(
                            `datasets/${saved.id}`,
                            "PUT",
                            {
                              title: rename,
                              revision: saved.revision,
                            },
                          );
                          setSaved(result);
                          setDataset(result.data);
                        }
                        setRename("");
                        setMessage(
                          t("Насловот е ажуриран со проверка на revision."),
                        );
                      })
                    }
                  >
                    {t("Зачувај наслов")}
                  </button>
                  {dashboard && (
                    <p>
                      {t("Dashboard #")} {dashboard.id} {t("· revision")}{" "}
                      {dashboard.revision} ·{" "}
                      <code>
                        {t('[datascope_dashboard id="')} {dashboard.id}"]
                      </code>
                      <br />
                      {t(
                        "Shortcode сега проверува пристап и прикажува наслов; интерактивниот renderer следува во T21.",
                      )}
                    </p>
                  )}
                </section>
              )}
              {saved && editorOpen && (
                <Suspense
                  fallback={
                    <p role="status">{t("Се вчитува dashboard editor…")}</p>
                  }
                >
                  <DashboardEditor
                    key={`editor-${previewKey}`}
                    dataset={saved}
                    initial={dashboard}
                    onDirty={setDashboardDirty}
                    onSaved={(result) => {
                      setDashboard(result);
                      void refresh();
                    }}
                  />
                </Suspense>
              )}
              <div hidden={editorOpen}>
                <AnalysisPanel
                  key={previewKey}
                  dataset={dataset}
                  raw={raw}
                  disabled={busy}
                  onPrepared={(next) => {
                    setDataset(next);
                    setSaved(null);
                    setDashboard(null);
                    setEditorOpen(false);
                    setDashboardDirty(false);
                    setDirty(true);
                    setMessage(
                      t("Подготовката е локална. Save ќе создаде нов dataset."),
                    );
                  }}
                />
              </div>
            </div>
          )}
          <footer>
            {t("DataScope WP ·")} {t("Самостоен проект")}
          </footer>
        </main>
      </div>
      <dialog
        ref={dialog}
        aria-labelledby="ds-delete-title"
        onCancel={() => setRemove(null)}
      >
        <h2 id="ds-delete-title">{t("Избриши го зачуваниот запис?")}</h2>
        {error && <p role="alert">{error}</p>}
        {dependencies.length > 0 && (
          <ul>
            {dependencies.map((d) => (
              <li key={d.id}>
                #{d.id} — {d.title}
              </li>
            ))}
          </ul>
        )}
        <p>
          {remove?.title}.{" "}
          {t(
            "Ова е трајно. Dataset што го користи dashboard не може да се избрише.",
          )}
        </p>
        <div className="actions">
          <button autoFocus onClick={() => setRemove(null)}>
            {t("Откажи")}
          </button>
          <button
            disabled={busy || dependencies.length > 0}
            className="danger"
            onClick={() =>
              void action(async () => {
                if (!remove) return;
                await api(`${kind}/${remove.id}`, "DELETE", {
                  revision: remove.revision,
                });
                setRemove(null);
                await refresh();
                setMessage(t("Записот е избришан."));
              })
            }
          >
            {t("Потврди бришење")}
          </button>
        </div>
      </dialog>
    </div>
  );
}
