import { t, format, getMessages, getLanguage } from "./i18n";
import React, { useEffect, useRef, useState } from "react";
import { Chart, registerables } from "chart.js";
import { __, setLocaleData } from "@wordpress/i18n";
import { previewFilter, type Result } from "./analytics";
import "./style.css";
Chart.register(...registerables);
declare global {
  interface Window {
    DataScopeWP?: {
      messages?: Record<string, string>;
      language?: "mk" | "en";
      nonceUrl?: string;
      api: string;
      root: string;
      nonce: string;
      localeData: Parameters<typeof setLocaleData>[0];
    };
  }
}
if (window.DataScopeWP?.localeData)
  setLocaleData(window.DataScopeWP.localeData, "datascope-wp");
const stages = [
  t("Податоци"),
  t("Внес"),
  t("Преглед"),
  t("Подготовка"),
  t("График"),
  "Dashboard",
  t("Приказ"),
];
const demo =
  "\u041C\u0435\u0441\u0435\u0446,\u041A\u0430\u0442\u0435\u0433\u043E\u0440\u0438\u0458\u0430,\u041F\u0440\u043E\u0434\u0430\u0436\u0431\u0430\n\u0408\u0430\u043D\u0443\u0430\u0440\u0438,\u041A\u043D\u0438\u0433\u0438,120\n\u0424\u0435\u0432\u0440\u0443\u0430\u0440\u0438,\u041A\u043D\u0438\u0433\u0438,180\n\u041C\u0430\u0440\u0442,\u041E\u043F\u0440\u0435\u043C\u0430,240\n\u0410\u043F\u0440\u0438\u043B,\u041E\u043F\u0440\u0435\u043C\u0430,-40";
export default function Prototype() {
  const [stage, setStage] = useState(0),
    [csv, setCsv] = useState(""),
    [sourceResult, setResult] = useState<Result | null>(null),
    [filter, setFilter] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [status, setStatus] = useState(""),
    [dirty, setDirty] = useState(false),
    [saved, setSaved] = useState<{
      column: string;
      sum: number;
      count: number;
    } | null>(null),
    [filename, setFilename] = useState(""),
    [mode, setMode] = useState<"bar" | "line">("bar"),
    [scenario, setScenario] = useState("normal");
  let result = sourceResult;
  let filterError = "";
  if (sourceResult && filter !== null) {
    try {
      result = previewFilter(sourceResult, filter);
    } catch (e) {
      result = null;
      filterError = (e as Error).message;
    }
  }
  const filterContext =
    filter === null
      ? t("Сите редици")
      : `${sourceResult?.headers[0]} = ${filter}`;
  const worker = useRef<Worker | null>(null),
    request = useRef(0),
    canvas = useRef<HTMLCanvasElement | null>(null),
    [deleting, setDeleting] = useState(false),
    dialog = useRef<HTMLDialogElement | null>(null);
  useEffect(() => {
    const w = new Worker(new URL("./analysis.worker.ts", import.meta.url), {
      type: "module",
    });
    worker.current = w;
    w.onmessage = (e) => {
      if (e.data.id !== request.current) return;
      setBusy(false);
      if (e.data.error) {
        setError(e.data.error);
        setResult(null);
      } else {
        setResult(e.data.result);
        setError("");
        setDirty(true);
        setStatus("");
      }
    };
    w.onerror = () => {
      setBusy(false);
      setError(t("Worker не успеа. Освежи ја страницата и пробај повторно."));
    };
    return () => w.terminate();
  }, []);
  useEffect(() => {
    const fn = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", fn);
    return () => window.removeEventListener("beforeunload", fn);
  }, [dirty]);
  useEffect(() => {
    if (!canvas.current || !result || stage < 4) return;
    const chart = new Chart(canvas.current, {
      type: mode,
      data: {
        labels: result.rows.map(
          (r, i) => r[result.headers[0]] || String(i + 1),
        ),
        datasets: [
          {
            label: result.column,
            data: result.values,
            backgroundColor: "#5b6df0",
            borderColor: "#5b6df0",
            borderWidth: 2,
            borderRadius: 5,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            display: false,
          },
        },
        scales: {
          y: {
            beginAtZero: true,
            grid: {
              color: "#edf0f6",
            },
          },
          x: {
            grid: {
              display: false,
            },
          },
        },
      },
    });
    return () => chart.destroy();
  }, [result, stage, mode, scenario]);
  useEffect(() => {
    if (deleting) dialog.current?.showModal();
    else dialog.current?.close();
  }, [deleting]);
  function run(value: string, name: string, column?: string) {
    setFilter(null);
    setCsv(value);
    setFilename(name);
    setBusy(true);
    setError("");
    setSaved(null);
    worker.current?.postMessage({
      messages: getMessages(),
      language: getLanguage(),
      csv: value,
      column,
      id: ++request.current,
    });
  }
  async function upload(file?: File) {
    if (!file) return;
    if (file.size > 65536) {
      setError(t("Избери CSV помал од 64 KiB за овој прототип."));
      return;
    }
    try {
      const bytes = await file.arrayBuffer();
      run(
        new TextDecoder("utf-8", {
          fatal: true,
        }).decode(bytes),
        file.name,
      );
      setStage(2);
    } catch {
      setError(
        t(
          "Датотеката не е UTF-8. Зачувај ја како CSV UTF-8 и пробај повторно.",
        ),
      );
    }
  }
  async function persist(load = false) {
    if (!window.DataScopeWP) {
      setError(
        t(
          "REST зачувување е достапно во локалниот WordPress. Отвори DataScope од административното мени.",
        ),
      );
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch(window.DataScopeWP.api, {
        method: load ? "GET" : "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          "X-WP-Nonce": window.DataScopeWP.nonce,
        },
        ...(load
          ? {}
          : {
              body: JSON.stringify(
                result && {
                  column: result.column,
                  sum: result.sum,
                  count: result.count,
                },
              ),
            }),
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.message || "REST error");
      setSaved(data);
      setStatus(
        data
          ? t(
              load
                ? t("Зачуваниот резултат е прочитан од WordPress.")
                : t("Резултатот е зачуван во WordPress."),
            )
          : t("Сè уште нема зачуван резултат."),
      );
      if (!load) setDirty(false);
    } catch (e) {
      setError(
        (e as Error).message +
          " " +
          t("Провери ја сесијата и обиди се повторно."),
      );
    } finally {
      setBusy(false);
    }
  }
  const table = result && (
    <div className="table-scroll">
      <table>
        <caption>
          {t(
            "Преглед на првите 10 редици — збирот ги опфаќа сите редици во активниот избор",
          )}
        </caption>
        <thead>
          <tr>
            {result.headers.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {result.rows.slice(0, 10).map((r, i) => (
            <tr key={i}>
              {result.headers.map((h) => (
                <td key={h}>{r[h]}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  return (
    <div className="ds-app">
      <aside className="ds-sidebar">
        <a
          className="brand"
          href="#"
          onClick={(e) => {
            e.preventDefault();
            setStage(0);
          }}
        >
          <span className="brand-symbol">▥</span> {t("DataScope")}{" "}
          <span className="wp-label">{t("WP")}</span>
        </a>
        <div className="workspace">
          {t("РАБОТЕН ПРОСТОР")}
          <strong>{t("Мојата анализа")}</strong>
        </div>
        <nav aria-label={t("Екрани на прототипот")}>
          {stages.map((s, i) => (
            <button
              key={s}
              aria-current={stage === i ? "step" : undefined}
              className={stage === i ? "active" : ""}
              onClick={() => setStage(i)}
            >
              <span className="nav-index">
                {String(i + 1).padStart(2, "0")}
              </span>
              {t(s)}
              {stage === i && <span className="nav-dot" />}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <span className="version-tag">{t("0.1 / FOUNDATION")}</span>
          <p>{t("Локални податоци. Јасни резултати.")}</p>
          <small>
            {window.DataScopeWP
              ? t("Поврзано со WordPress")
              : t("Самостоен UX преглед")}
          </small>
        </div>
      </aside>
      <div className="ds-content">
        <header className="topbar">
          <span>
            {t("DataScope")} <span className="slash">/</span> {t(stages[stage])}
          </span>
          <div className="top-status">
            <i className={dirty ? "amber" : "green"} />
            {dirty ? t("Незачувани промени") : t("Прототип T01–T05")}
            <span className="avatar">{t("М")}</span>
          </div>
        </header>
        <main>
          <div className="eyebrow">{t("ОД ПОДАТОЦИ ДО ПРИКАЗ")}</div>
          <div className="page-title">
            <div>
              <h1>{t(stages[stage])}</h1>
              <p>
                {t(
                  [
                    t("Започни со табела. Откриј ја приказната во бројките."),
                    t("Твојата анализа започнува со една датотека."),
                    t("Провери што содржат податоците пред да продолжиш."),
                    t("Подготви ги податоците со јасни, обратливи чекори."),
                    t("Избери колона и погледни ги вредностите."),
                    t("Едно место за твоите графици и показатели."),
                    t("Преглед на контролната табла без алатки за уредување."),
                  ][stage],
                )}
              </p>
            </div>
            <span className="badge">{t("Работен прототип")}</span>
          </div>
          <div className="scope-note">
            {t(
              "Работи: CSV → Web Worker → збир → график → REST резултат. Подготовката, целосното зачувување dashboard и viewer се UX-прегледи за следните тикети.",
            )}
          </div>
          <div className="state-tools">
            <label>
              {t("UX состојба")}{" "}
              <select
                value={scenario}
                onChange={(e) => setScenario(e.target.value)}
              >
                <option value="normal">{t("Нормална")}</option>
                <option value="empty">{t("Празна")}</option>
                <option value="loading">{t("Вчитување")}</option>
                <option value="error">{t("Грешка")}</option>
              </select>
            </label>
            <span>{t("Дизајн-преглед · не менува податоци")}</span>
          </div>
          {(error || filterError || scenario === "error") && (
            <div role="alert" className="alert">
              <strong>{t("Потребна е проверка")}</strong>
              <p>
                {error ||
                  filterError ||
                  t(
                    "Датотеката не може да се прочита. Провери го CSV форматот и обиди се повторно.",
                  )}
              </p>
              <button
                onClick={() => {
                  setError("");
                  setScenario("normal");
                  setStage(1);
                }}
              >
                {t("Назад кон внес")}
              </button>
            </div>
          )}
          {(busy || scenario === "loading") && (
            <div role="status" className="loading">
              {t("Обработка на податоците…")}
            </div>
          )}
          {scenario === "empty" ? (
            <section className="panel empty">
              <span className="empty-icon">▤</span>
              <h2>{t("Сè уште нема податоци")}</h2>
              <p>{t("Прикачи CSV или отвори го примерот за да започнеш.")}</p>
              <button
                className="primary"
                onClick={() => {
                  setScenario("normal");
                  setStage(1);
                }}
              >
                {t("Додај податоци")}
              </button>
            </section>
          ) : (
            <>
              {stage === 0 && (
                <>
                  <section className="welcome">
                    <div>
                      <span className="eyebrow">{t("ПРВА АНАЛИЗА")}</span>
                      <h2>
                        {t("Твоите податоци,")}
                        <br />
                        {t("во појасна слика.")}
                      </h2>
                      <p>
                        {t(
                          "Внеси CSV, избери бројчена колона и создај прв график. Сè започнува локално во твојот прелистувач.",
                        )}
                      </p>
                      <button className="primary" onClick={() => setStage(1)}>
                        {t("Нова анализа")} <span>↗</span>
                      </button>
                    </div>
                    <div className="mini-chart" aria-hidden="true">
                      {[35, 58, 46, 80, 65, 95].map((h, i) => (
                        <div
                          key={i}
                          style={{
                            height: h + "%",
                          }}
                        />
                      ))}
                    </div>
                  </section>
                  <div className="section-heading">
                    <h2>{t("Податоци во оваа сесија")}</h2>
                    <span>
                      {result ? "01" : "00"} {t("DATASET")}
                    </span>
                  </div>
                  {result ? (
                    <section className="panel dataset">
                      <span className="file-icon">{t("CSV")}</span>
                      <div>
                        <h3>{filename}</h3>
                        <p>
                          {result.count} {t("редици")} · {result.headers.length}{" "}
                          {t("колони")} · {t("Локално")}
                        </p>
                      </div>
                      <button onClick={() => setStage(2)}>{t("Отвори")}</button>
                      <button
                        className="danger"
                        onClick={() => setDeleting(true)}
                      >
                        {t("Отстрани")}
                      </button>
                    </section>
                  ) : (
                    <section className="panel">
                      <p>
                        {t(
                          "Нема внесена датотека. Можеш да ја испробаш алатката со пример-податоци.",
                        )}
                      </p>
                      <button
                        onClick={() => {
                          run(demo, "sales.csv");
                          setStage(2);
                        }}
                      >
                        {t("Отвори пример: продажба")}
                      </button>
                    </section>
                  )}
                </>
              )}
              {stage === 1 && (
                <section className="panel">
                  <div
                    className="dropzone"
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      void upload(e.dataTransfer.files[0]);
                    }}
                  >
                    <span className="empty-icon">↑</span>
                    <h2>{t("Повлечи ја CSV-датотеката тука")}</h2>
                    <p>
                      {t("UTF-8 · CSV ·")}{" "}
                      {t("до 64 KiB / 1.000 редици во прототипот")}
                    </p>
                    <label className="primary file-button">
                      {t("Избери датотека")}
                      <input
                        aria-label={t("Избери CSV датотека")}
                        type="file"
                        accept=".csv,text/csv"
                        onChange={(e) => void upload(e.target.files?.[0])}
                      />
                    </label>
                  </div>
                  <div className="import-foot">
                    <p>
                      {t(
                        "Датотеката останува локална. Save испраќа само колона, збир и број на вредности.",
                      )}
                    </p>
                    <button
                      onClick={() => {
                        run(demo, "sales.csv");
                        setStage(2);
                      }}
                    >
                      {t("Користи пример")}
                    </button>
                  </div>
                </section>
              )}
              {stage >= 2 && !result && (
                <section className="panel empty">
                  <h2>{t("Прво внеси податоци")}</h2>
                  <p>
                    {t("За овој екран е потребна валидна бројчена колона.")}
                  </p>
                  <button className="primary" onClick={() => setStage(1)}>
                    {t("Кон внес")}
                  </button>
                </section>
              )}
              {result && stage === 2 && (
                <>
                  <div className="stats">
                    <article>
                      <span>{t("РЕДИЦИ")}</span>
                      <strong>{result.count}</strong>
                    </article>
                    <article>
                      <span>{t("КОЛОНИ")}</span>
                      <strong>{result.headers.length}</strong>
                    </article>
                    <article>
                      <span>{t("ИЗБРАНА МЕРКА")}</span>
                      <strong className="text-stat">{result.column}</strong>
                    </article>
                  </div>
                  <section className="panel">
                    {table}
                    <div className="actions">
                      <button onClick={() => setStage(1)}>
                        {t("Промени датотека")}
                      </button>
                      <button className="primary" onClick={() => setStage(3)}>
                        {t("Продолжи")} →
                      </button>
                    </div>
                  </section>
                </>
              )}
              {result && stage === 3 && (
                <section className="panel">
                  <span className="badge">{t("UX преглед · T12")}</span>
                  <h2>{t("Подготовка без скриени промени")}</h2>
                  <p>
                    {t(
                      "Во оваа верзија податоците остануваат непроменети. Следните операции се планирани за T12.",
                    )}
                  </p>
                  {[
                    t("Отстрани празни места во текст"),
                    t("Отстрани целосни дупликати"),
                    t("Исклучи редици со празни вредности"),
                  ].map((s) => (
                    <div className="planned" key={s}>
                      <span>{t(s)}</span>
                      <span>{t("Планирано")}</span>
                    </div>
                  ))}
                  <div className="actions">
                    <button onClick={() => setStage(2)}>{t("Назад")}</button>
                    <button className="primary" onClick={() => setStage(4)}>
                      {t("Продолжи без промени")}
                    </button>
                  </div>
                </section>
              )}
              {sourceResult && stage >= 4 && (
                <section className="panel">
                  <label>
                    {t("Пример-филтер по првата колона")} ·{" "}
                    {sourceResult.headers[0]}
                    <select
                      value={filter === null ? "all" : `value:${filter}`}
                      onChange={(e) => {
                        setFilter(
                          e.target.value === "all"
                            ? null
                            : e.target.value.slice(6),
                        );
                        setDirty(true);
                        setStatus("");
                        setSaved(null);
                      }}
                    >
                      <option value="all">{t("Сите редици")}</option>
                      {[
                        ...new Set(
                          sourceResult.rows.map(
                            (row) => row[sourceResult.headers[0]],
                          ),
                        ),
                      ].map((value) => (
                        <option key={value} value={`value:${value}`}>
                          {value || t("Празна вредност")}
                        </option>
                      ))}
                    </select>
                  </label>
                  <p aria-live="polite">
                    {filterContext} · {result?.count ?? 0} /{" "}
                    {sourceResult.count}{" "}
                    {t(
                      "редици — графикот, табелата и KPI го користат истиот избор.",
                    )}
                  </p>
                </section>
              )}
              {result && stage >= 4 && (
                <>
                  <div className="builder-grid">
                    {stage === 4 && (
                      <section className="panel controls">
                        <h2>{t("Поставки на график")}</h2>
                        <label>
                          {t("Бројчена колона")}
                          <select
                            value={result.column}
                            onChange={(e) => run(csv, filename, e.target.value)}
                          >
                            {result.headers.map((h) => (
                              <option key={h}>{h}</option>
                            ))}
                          </select>
                        </label>
                        <label>
                          {t("Вид на график")}
                          <select
                            value={mode}
                            onChange={(e) => {
                              setMode(e.target.value as "bar" | "line");
                              setDirty(true);
                            }}
                          >
                            <option value="bar">{t("Столбест")}</option>
                            <option value="line">
                              {t("Линиски · редослед од CSV")}
                            </option>
                          </select>
                        </label>
                        <p>
                          {t(
                            "X: првата колона. Y: вредност по редица. Ова не е групирање; збирот подолу ги опфаќа редиците од активниот избор.",
                          )}
                        </p>
                        <label>
                          {t("Единица")}
                          <input value={t("Не е зададена")} readOnly />
                        </label>
                        <button className="primary" onClick={() => setStage(5)}>
                          {t("Прегледај dashboard")}
                        </button>
                      </section>
                    )}
                    <section className="panel chart-panel">
                      <div className="section-heading">
                        <h2>
                          {result.column} {t("по редица")}
                        </h2>
                        <span className="badge">{filterContext}</span>
                      </div>
                      <div className="chart-wrap">
                        <canvas
                          ref={canvas}
                          role="img"
                          aria-label={`${result.column}: ${result.values.join(", ")}`}
                        />
                      </div>
                      <details>
                        <summary>{t("Прикажи табела на вредности")}</summary>
                        {table}
                      </details>
                    </section>
                  </div>
                  <div className="stats">
                    <article>
                      <span>
                        {t("ЗБИР")} · {result.column}
                      </span>
                      <strong>
                        {result.sum.toLocaleString(getLanguage())}
                      </strong>
                      <small>
                        {filterContext} · {t("единица не е зададена")}
                      </small>
                    </article>
                    <article>
                      <span>{t("ВАЛИДНИ ВРЕДНОСТИ")}</span>
                      <strong>{result.count}</strong>
                    </article>
                    <article>
                      <span>{t("СТАТУС НА ПОДАТОЦИ")}</span>
                      <strong className="text-stat">{t("Локално")}</strong>
                      <small>{t("Суровите редици не се испраќаат")}</small>
                    </article>
                  </div>
                  {stage === 5 && (
                    <section className="panel">
                      <div className="section-heading">
                        <h2>{t("WordPress REST прототип")}</h2>
                        <span className="badge">{t("T02")}</span>
                      </div>
                      <p>
                        {t(
                          "Се зачувуваат само избраната колона, збирот и бројот на вредности. Целосен dashboard Save следува во T20.",
                        )}
                      </p>
                      <div className="actions">
                        <button onClick={() => setStage(4)}>
                          {t("Уреди график")}
                        </button>
                        <button onClick={() => setStage(6)}>
                          {t("Приказ")}
                        </button>
                        <button
                          disabled={busy}
                          onClick={() => void persist(true)}
                        >
                          {t("Прочитај зачуван резултат")}
                        </button>
                        <button
                          className="primary"
                          disabled={busy}
                          onClick={() => void persist()}
                        >
                          {t("Зачувај резултат во WordPress")}
                        </button>
                      </div>
                    </section>
                  )}
                  {stage === 6 && (
                    <div className="scope-note">
                      {t(
                        "Ова е UX viewer во plugin-от со пример-филтер. Shortcode и целосниот систем за филтри се планирани за T21 и T13.",
                      )}
                    </div>
                  )}
                </>
              )}
            </>
          )}
          {status && (
            <p role="status" className="success">
              {status}
            </p>
          )}
          {saved && (
            <section className="panel" aria-label={t("Зачуван резултат")}>
              <h3>{t("Од WordPress базата")}</h3>
              <p>
                {saved.column}: <strong>{saved.sum}</strong> {t("· n =")}{" "}
                {saved.count}
              </p>
            </section>
          )}
          <footer>
            {t("DataScope WP")} <span>·</span> {t("Самостоен проект")}{" "}
            <span>·</span> {t("T01–T05")}
          </footer>
        </main>
      </div>
      <dialog ref={dialog} onCancel={() => setDeleting(false)}>
        <h2>{t("Отстрани ја локалната датотека?")}</h2>
        <p>
          {t(
            "Незачуваната анализа ќе се изгуби. Ова не го брише зачуваниот REST резултат.",
          )}
        </p>
        <div className="actions">
          <button autoFocus onClick={() => setDeleting(false)}>
            {t("Откажи")}
          </button>
          <button
            className="danger"
            onClick={() => {
              request.current++;
              setResult(null);
              setCsv("");
              setDirty(false);
              setBusy(false);
              setDeleting(false);
            }}
          >
            {t("Отстрани")}
          </button>
        </div>
      </dialog>
    </div>
  );
}
