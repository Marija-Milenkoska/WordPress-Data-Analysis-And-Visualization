import { t, format } from "./i18n";
import React, { useEffect, useRef, useMemo, useState } from "react";
import {
  validate,
  type Cell,
  type Dataset,
  type Filter,
  type Transformation,
} from "./contracts";
import type { RawTable } from "./import";
import {
  display,
  profile,
  fingerprint,
  transform,
  filterRows,
  groupRows,
  statistics,
  pearson,
  type GroupOptions,
} from "./data-engine";
import "./analysis.css";
import { useAnalysis, createWorker } from "./use-analysis";
import { JobClient } from "./worker-client";
const pageSize = 20;
const operationLabels = {
  trim: "Trim text",
  rename: t("Преименувај колона"),
  exclude: t("Исклучи колони"),
  deduplicate: t("Отстрани целосни дупликати"),
  "drop-missing": t("Исклучи редици со null"),
};
const statLabels = {
  sum: t("Збир"),
  mean: t("Просек"),
  median: t("Медијана"),
  min: t("Минимум"),
  max: t("Максимум"),
  stddev: t("Стандардна девијација (n−1)"),
};
function Pager({
  page,
  total,
  onPage,
}: {
  page: number;
  total: number;
  onPage: (p: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="ds-pager">
      <button disabled={page <= 1} onClick={() => onPage(page - 1)}>
        {t("← Претходна")}
      </button>
      <span>
        {t("Страница")} {page} / {pages} · {total} {t("редици")}
      </span>
      <button disabled={page >= pages} onClick={() => onPage(page + 1)}>
        {t("Следна →")}
      </button>
    </div>
  );
}
export default function AnalysisPanel({
  dataset,
  raw,
  onPrepared,
  disabled = false,
}: {
  dataset: Dataset;
  raw: RawTable | null;
  onPrepared: (d: Dataset) => void;
  disabled?: boolean;
}) {
  const [base] = useState(dataset);
  const [steps, setSteps] = useState<Transformation[]>([]);
  const [sourceHash, setSourceHash] = useState(
    base.preparation?.sourceFingerprint ?? "",
  );
  const [operation, setOperation] = useState<Transformation["op"]>("trim");
  const [selected, setSelected] = useState<string[]>([]),
    [name, setName] = useState("");
  const [candidate, setCandidate] = useState<{
    data: Dataset;
    op: Transformation;
  } | null>(null);
  const [preparing, setPreparing] = useState(false),
    [error, setError] = useState("");
  const [filters, setFilters] = useState<Filter[]>([]),
    [column, setColumn] = useState(dataset.columns[0].id);
  const [operator, setOperator] = useState<Filter["op"]>("contains"),
    [values, setValues] = useState<string[]>([]);
  const [text, setText] = useState(""),
    [min, setMin] = useState(""),
    [max, setMax] = useState("");
  const [page, setPage] = useState(1),
    [rawPage, setRawPage] = useState(1),
    [groupPage, setGroupPage] = useState(1);
  const [sort, setSort] = useState(""),
    [descending, setDescending] = useState(false);
  const numbers = dataset.columns.filter((c) => c.type === "number");
  const [measure, setMeasure] = useState(numbers[0]?.id ?? ""),
    [unit, setUnit] = useState("");
  const [correlation, setCorrelation] = useState<string[]>([]);
  const [group, setGroup] = useState<GroupOptions>({
    columnId: dataset.columns[0].id,
    period: "month",
    missing: "include",
    op: "count",
    measure: numbers[0]?.id,
  });
  const analysis = useAnalysis(dataset, {
    filters,
    measure,
    group,
    correlation,
    sort,
    descending,
  });
  const quality = analysis.data?.profile ?? {
    rows: dataset.rows.length,
    columns: dataset.columns.length,
    duplicates: 0,
    fields: [],
  };
  const preparationClient = useRef<JobClient | null>(null);
  const preparationGeneration = useRef(0);
  useEffect(
    () => () => {
      preparationGeneration.current++;
      preparationClient.current?.dispose();
    },
    [],
  );
  const rowIndices = useMemo(
    () => new Map(dataset.rows.map((r, i) => [r, i])),
    [dataset],
  );
  const invalidRows = useMemo(
    () =>
      new Map(
        dataset.invalidCells?.map((c) => [c.columnId, new Set(c.rows)]) ?? [],
      ),
    [dataset],
  );
  const subset = useMemo(
    () => (analysis.data?.indices ?? []).map((i) => dataset.rows[i]),
    [analysis.data, dataset],
  );
  const ordered = subset;
  const stats = analysis.data?.stats ?? statistics([]);
  const grouped = analysis.data?.grouped ?? {
    excluded: 0,
    groups: [],
  };
  const maxBar = Math.max(
    1,
    ...grouped.groups.map((g) => Math.abs(g.value ?? 0)),
  );
  const activeColumn = dataset.columns.find((c) => c.id === column)!;
  const allowed: Filter["op"][] =
    activeColumn.type === "number" || activeColumn.type === "date"
      ? ["range", "in", "is-missing"]
      : activeColumn.type === "boolean"
        ? ["in", "is-missing"]
        : ["contains", "in", "is-missing"];
  const effectiveOp = allowed.includes(operator) ? operator : allowed[0];
  const options = useMemo(
    () => [...new Set(dataset.rows.map((r) => JSON.stringify(r[column])))],
    [dataset, column],
  );
  const context = format(
    "%1$s / %2$s редици · %3$s активни филтри",
    subset.length,
    dataset.rows.length,
    filters.length,
  );
  const matrix = analysis.data?.matrix ?? correlation.map(() => []);
  function resetAnalysis(d: Dataset) {
    setFilters([]);
    setPage(1);
    setGroupPage(1);
    setSort("");
    setCorrelation([]);
    setSelected([]);
    setColumn(d.columns[0].id);
    setValues([]);
    setText("");
    setMin("");
    setMax("");
    const numeric = d.columns.find((c) => c.type === "number")?.id ?? "";
    setMeasure(numeric);
    setGroup({
      ...group,
      columnId: d.columns[0].id,
      op: "count",
      measure: numeric,
    });
    onPrepared(d);
  }
  async function preview() {
    setError("");
    setPreparing(true);
    const id = ++preparationGeneration.current;
    try {
      const op: Transformation = {
        op: operation,
        columnIds: operation === "deduplicate" ? [] : selected,
        ...(operation === "rename"
          ? {
              name,
            }
          : {}),
      };
      preparationClient.current?.dispose();
      preparationClient.current = new JobClient(
        createWorker,
        base,
        "preparation-base",
      );
      const result = await preparationClient.current.run<{
        dataset: Dataset;
        hash: string;
      }>({
        type: "prepare",
        operations: [...steps, op],
        hash: sourceHash,
      });
      if (id !== preparationGeneration.current) return;
      setSourceHash(result.hash);
      setCandidate({
        data: result.dataset,
        op,
      });
    } catch (e) {
      if (id === preparationGeneration.current) setError((e as Error).message);
    } finally {
      if (id === preparationGeneration.current) setPreparing(false);
    }
  }
  async function undo(reset = false) {
    const next = reset ? [] : steps.slice(0, -1);
    setPreparing(true);
    setError("");
    const id = ++preparationGeneration.current;
    try {
      preparationClient.current?.dispose();
      preparationClient.current = new JobClient(
        createWorker,
        base,
        "preparation-base",
      );
      const result = await preparationClient.current.run<{
        dataset: Dataset;
        hash: string;
      }>({
        type: "prepare",
        operations: next,
        hash: sourceHash,
      });
      if (id !== preparationGeneration.current) return;
      const data = result.dataset;
      setSteps(next);
      setCandidate(null);
      setError("");
      resetAnalysis(data);
    } catch (e) {
      if (id === preparationGeneration.current) setError((e as Error).message);
    } finally {
      if (id === preparationGeneration.current) setPreparing(false);
    }
  }
  function addFilter() {
    setError("");
    if (filters.length >= 20) {
      setError(t("Дозволени се најмногу 20 филтри."));
      return;
    }
    let f: Filter = {
      columnId: column,
      op: effectiveOp,
    };
    if (effectiveOp === "contains") f.values = [text];
    if (effectiveOp === "in")
      f.values = values.map((v) => JSON.parse(v) as Cell);
    if (effectiveOp === "range") {
      if (!min || !max) {
        setError(t("Внеси ги двете вклучени граници."));
        return;
      }
      f = {
        ...f,
        min: activeColumn.type === "number" ? Number(min) : min,
        max: activeColumn.type === "number" ? Number(max) : max,
      };
    }
    const errors = validate("Filter", f, dataset);
    if (errors.length) {
      setError(errors[0].message);
      return;
    }
    setFilters([...filters, f]);
    setPage(1);
    setGroupPage(1);
  }
  return (
    <div className="ds-analysis">
      {analysis.loading && (
        <p role="status">
          {analysis.stage} · {analysis.progress}%{" "}
          <button onClick={analysis.cancel}>{t("Откажи анализа")}</button>
        </p>
      )}
      {analysis.error && (
        <p role="alert">
          {analysis.error}{" "}
          <button onClick={analysis.retry}>{t("Повтори анализа")}</button>
        </p>
      )}
      {preparing && (
        <p role="status">
          {t("Подготовка во Worker…")}{" "}
          <button
            onClick={() => {
              preparationGeneration.current++;
              preparationClient.current?.cancel();
              setPreparing(false);
            }}
          >
            {t("Откажи подготовка")}
          </button>
        </p>
      )}
      <section className="panel">
        <h3>{t("Квалитет на податоците")}</h3>
        <p>
          {quality.rows} {t("редици ·")} {quality.columns} {t("колони ·")}{" "}
          {quality.duplicates}{" "}
          {t(
            "повторени редици (по првото појавување). Профилот го опфаќа целиот dataset, пред филтри.",
          )}
        </p>
        <p className="ds-help">
          {t(
            "Празно = изворна празна вредност; невалидно = конвертирано во null со потврда. Нула и false се валидни. Distinct не вклучува null.",
          )}
        </p>
        <div className="table-scroll" tabIndex={0} role="region" aria-label={t("Табела со хоризонтално скролање")}>
          <table>
            <thead>
              <tr>
                <th>{t("Колона")}</th>
                <th>{t("Празно")}</th>
                <th>{t("Невалидно")}</th>
                <th>{t("Distinct")}</th>
                <th>{t("Min / max")}</th>
                <th>{t("Примери")}</th>
              </tr>
            </thead>
            <tbody>
              {quality.fields.map((f) => (
                <tr key={f.id}>
                  <th>{dataset.columns.find((c) => c.id === f.id)!.name}</th>
                  <td>{f.missing}</td>
                  <td>{f.invalid}</td>
                  <td>{f.distinct}</td>
                  <td>
                    {display(f.min)} / {display(f.max)}
                  </td>
                  <td>
                    {f.examples
                      .map((v) =>
                        typeof v === "string" ? JSON.stringify(v) : display(v),
                      )
                      .join(" · ")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!dataset.invalidCells && (
          <p className="ds-help">
            {t(
              "За постари снимки без евиденција на конверзија, потеклото на null не е познато; тие се бројат како празни.",
            )}
          </p>
        )}
        {raw && (
          <details>
            <summary>
              {t("Изворен CSV преглед — пред конверзија и подготовка")}
            </summary>
            <p>
              {t(
                "Оригинални текстуални вредности; typed прегледот е во табелата подолу. Редниот број е позиција во изворот, не во филтрираниот резултат.",
              )}
            </p>
            <div className="table-scroll" tabIndex={0} role="region" aria-label={t("Табела со хоризонтално скролање")}>
              <table>
                <thead>
                  <tr>
                    <th>{t("Ред")}</th>
                    {raw.headers.map((h, i) => (
                      <th key={i}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {raw.rows
                    .slice((rawPage - 1) * pageSize, rawPage * pageSize)
                    .map((row, i) => (
                      <tr key={i}>
                        <th>{(rawPage - 1) * pageSize + i + 2}</th>
                        {row.map((v, j) => (
                          <td key={j}>
                            <code className="ds-raw">{JSON.stringify(v)}</code>
                          </td>
                        ))}
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
            <Pager page={rawPage} total={raw.rows.length} onPage={setRawPage} />
          </details>
        )}
      </section>
      <section className="panel">
        <h3>{t("Подготовка со потврда")}</h3>
        <p>
          {t(
            "Изворот останува непроменет. Подготовката создава нова снимка при Save. Нема автоматско пополнување или отстранување outliers.",
          )}
        </p>
        <fieldset
          disabled={disabled || preparing || !!candidate}
          className="ds-controls"
        >
          <legend>{t("Операција")}</legend>
          <label>
            {t("Вид")}{" "}
            <select
              value={operation}
              onChange={(e) =>
                setOperation(e.target.value as Transformation["op"])
              }
            >
              {Object.entries(operationLabels).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          {operation !== "deduplicate" && (
            <label>
              {t("Колони (Ctrl/Cmd за повеќе)")}{" "}
              <select
                multiple
                value={selected}
                onChange={(e) =>
                  setSelected(
                    Array.from(e.target.selectedOptions, (o) => o.value),
                  )
                }
              >
                {dataset.columns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.type})
                  </option>
                ))}
              </select>
            </label>
          )}
          {operation === "rename" && (
            <label>
              {t("Ново име")}{" "}
              <input
                maxLength={200}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
          )}
          <button onClick={() => void preview()}>
            {t("Прегледај промена")}
          </button>
        </fieldset>
        {error && (
          <p role="alert" className="ds-error">
            {error}
          </p>
        )}
        {candidate && (
          <div
            className="ds-confirm"
            role="region"
            aria-label={t("Потврда на подготовка")}
          >
            <strong>{operationLabels[candidate.op.op]}</strong>
            <p>
              {t("Пред:")} {dataset.rows.length} {t("редици /")}{" "}
              {dataset.columns.length} {t("колони → По:")}{" "}
              {candidate.data.rows.length} {t("редици /")}{" "}
              {candidate.data.columns.length} {t("колони.")}
            </p>
            <p>
              {t("Променети вредности или исклучени полиња:")}{" "}
              {dataset.rows.reduce(
                (n, r) =>
                  n +
                  candidate.op.columnIds.filter(
                    (id) =>
                      (candidate.op.op === "trim" &&
                        typeof r[id] === "string" &&
                        r[id] !== String(r[id]).trim()) ||
                      candidate.op.op === "exclude",
                  ).length,
                0,
              )}
              {candidate.op.op === "rename"
                ? format(" · Ново име: %1$s", candidate.op.name)
                : ""}
            </p>
            <button
              className="primary"
              disabled={disabled}
              onClick={() => {
                setSteps([...steps, candidate.op]);
                resetAnalysis(candidate.data);
                setCandidate(null);
              }}
            >
              {t("Потврди промена")}
            </button>
            <button onClick={() => setCandidate(null)}>
              {t("Откажи промена")}
            </button>
          </div>
        )}
        <div className="actions">
          <button
            disabled={!steps.length || disabled || preparing}
            onClick={() => undo()}
          >
            {t("Undo последна промена")}
          </button>
          <button
            disabled={!steps.length || disabled || preparing}
            onClick={() => undo(true)}
          >
            {t("Reset на почетокот на сесијата")}
          </button>
        </div>
        <details>
          <summary>
            {t("Историја на подготовката (")}{" "}
            {dataset.preparation?.operations.length ?? 0})
          </summary>
          <p className="ds-fingerprint">
            {t("SHA-256:")}{" "}
            {dataset.preparation?.sourceFingerprint ??
              t("Се пресметува при првата подготовка.")}
          </p>
          <ol>
            {dataset.preparation?.operations.map((op, i) => (
              <li key={i}>
                {operationLabels[op.op]} · {op.columnIds.join(", ")}{" "}
                {op.name ?? ""}
              </li>
            ))}
          </ol>
          <p>
            {t(
              "Историјата се зачувува со dataset; Undo/Reset важат за тековната сесија. Филтрите се ресетираат по подготовка.",
            )}
          </p>
        </details>
      </section>
      <section className="panel">
        <h3>{t("Филтри и преглед")}</h3>
        {error && (
          <p role="alert" className="ds-error">
            {error}
          </p>
        )}
        <p>
          {t(
            "AND меѓу филтрите; OR меѓу избраните категории. Интервалите ги вклучуваат двете граници. „Содржи“ не разликува големи и мали букви.",
          )}
        </p>
        <div className="ds-controls">
          <label>
            {t("Колона за филтер")}{" "}
            <select
              value={column}
              onChange={(e) => {
                setColumn(e.target.value);
                setValues([]);
                setMin("");
                setMax("");
              }}
            >
              {dataset.columns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("Услов")}{" "}
            <select
              value={effectiveOp}
              onChange={(e) => setOperator(e.target.value as Filter["op"])}
            >
              {allowed.map((op) => (
                <option key={op} value={op}>
                  {
                    {
                      in: t("Една од категориите"),
                      contains: t("Содржи"),
                      range: t("Вклучен интервал"),
                      "is-missing": t("Недостига (null)"),
                    }[op]
                  }
                </option>
              ))}
            </select>
          </label>
          {effectiveOp === "contains" && (
            <label>
              {t("Текст")}{" "}
              <input value={text} onChange={(e) => setText(e.target.value)} />
            </label>
          )}
          {effectiveOp === "in" && (
            <label>
              {t("Вредности (Ctrl/Cmd за повеќе)")}{" "}
              <select
                multiple
                value={values}
                onChange={(e) =>
                  setValues(
                    Array.from(e.target.selectedOptions, (o) => o.value),
                  )
                }
              >
                {options.map((v) => (
                  <option key={v} value={v}>
                    {JSON.parse(v) === null ? "(null)" : v}
                  </option>
                ))}
              </select>
            </label>
          )}
          {effectiveOp === "range" && (
            <>
              <label>
                {t("Од (вклучено)")}{" "}
                <input
                  type={activeColumn.type === "date" ? "date" : "number"}
                  step="any"
                  value={min}
                  onChange={(e) => setMin(e.target.value)}
                />
              </label>
              <label>
                {t("До (вклучено)")}{" "}
                <input
                  type={activeColumn.type === "date" ? "date" : "number"}
                  step="any"
                  value={max}
                  onChange={(e) => setMax(e.target.value)}
                />
              </label>
            </>
          )}
          <button onClick={addFilter}>{t("Додај филтер")}</button>
          <button
            disabled={!filters.length}
            onClick={() => {
              setFilters([]);
              setPage(1);
              setGroupPage(1);
            }}
          >
            {t("Исчисти филтри")}
          </button>
        </div>
        <ul className="ds-filter-list">
          {filters.map((f, i) => (
            <li key={i}>
              {dataset.columns.find((c) => c.id === f.columnId)!.name} · {f.op}{" "}
              ·{" "}
              {f.values
                ?.map((v) => (v === null ? "null" : String(v)))
                .join(" / ") ??
                (f.op === "range" ? `${f.min} → ${f.max}` : "null")}{" "}
              <button
                aria-label={format("Отстрани филтер %1$s", i + 1)}
                onClick={() => {
                  setFilters(filters.filter((_, j) => i !== j));
                  setPage(1);
                  setGroupPage(1);
                }}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
        <p role="status">
          <strong>{context}</strong>{" "}
          {t(
            "· Истиот subset се користи за табелата, KPI, групирањето и корелациите.",
          )}
        </p>
        <div className="ds-controls">
          <label>
            {t("Сортирај приказ")}{" "}
            <select
              value={sort}
              onChange={(e) => {
                setSort(e.target.value);
                setPage(1);
              }}
            >
              <option value="">{t("Изворен редослед")}</option>
              {dataset.columns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              checked={descending}
              onChange={(e) => setDescending(e.target.checked)}
            />{" "}
            {t("Опаѓачки (null последни)")}
          </label>
        </div>
        {!subset.length ? (
          <p className="ds-empty">{t("Нема редици за избраните филтри.")}</p>
        ) : (
          <div className="table-scroll" tabIndex={0} role="region" aria-label={t("Табела со хоризонтално скролање")}>
            <table>
              <thead>
                <tr>
                  {dataset.columns.map((c) => (
                    <th key={c.id}>
                      {c.name}
                      <br />
                      <small>{c.type}</small>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ordered
                  .slice((page - 1) * pageSize, page * pageSize)
                  .map((r, i) => (
                    <tr key={i}>
                      {dataset.columns.map((c) => (
                        <td key={c.id}>
                          {r[c.id] === null ? (
                            <em>
                              {invalidRows.get(c.id)?.has(rowIndices.get(r)!)
                                ? t("невалидно → null")
                                : "null"}
                            </em>
                          ) : (
                            String(r[c.id])
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
        <Pager page={page} total={subset.length} onPage={setPage} />
      </section>
      <section className="panel">
        <h3>{t("Описна статистика и KPI")}</h3>
        <p>{context}</p>
        <div className="ds-controls">
          <label>
            {t("Бројчена колона")}{" "}
            <select
              value={measure}
              onChange={(e) => setMeasure(e.target.value)}
            >
              <option value="">{t("Избери мерка")}</option>
              {numbers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("Единица (по избор)")}{" "}
            <input
              maxLength={80}
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
            />
          </label>
        </div>
        <p>
          {t("Редици:")} <strong>{subset.length}</strong>{" "}
          {t("· Валидни бројчени вредности n:")} <strong>{stats.n}</strong>{" "}
          {t("· Unique (без null):")}{" "}
          <strong>{analysis.data?.unique ?? 0}</strong>
        </p>
        <div className="ds-kpis">
          {Object.entries(statLabels).map(([op, label]) => {
            const value = stats[op as keyof typeof statLabels];
            return (
              <article key={op}>
                <span>
                  {label} ·{" "}
                  {dataset.columns.find((c) => c.id === measure)?.name ??
                    t("Нема избрана колона")}
                </span>
                <strong>
                  {value === null
                    ? op === "stddev" && stats.n < 2
                      ? t("Недоволно податоци")
                      : stats.n
                        ? t("Над бројчениот опсег")
                        : t("Нема податоци")
                    : display(value)}
                </strong>
                <small>
                  {unit} {t("· valid n=")} {stats.n} · {filters.length}{" "}
                  {t("филтри")}
                </small>
              </article>
            );
          })}
        </div>
        <p className="ds-help">
          {t(
            "Null се исклучува. Пресметките не се заокружуваат; приказот користи до 10 значајни цифри. Sample SD бара најмалку 2 вредности.",
          )}
        </p>
      </section>
      <section className="panel">
        <h3>{t("Групирање")}</h3>
        <p>{context}</p>
        <div className="ds-controls">
          <label>
            {t("Групирај по")}{" "}
            <select
              value={group.columnId}
              onChange={(e) => {
                setGroup({
                  ...group,
                  columnId: e.target.value,
                });
                setGroupPage(1);
              }}
            >
              {dataset.columns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          {dataset.columns.find((c) => c.id === group.columnId)?.type ===
            "date" && (
            <label>
              {t("Период")}{" "}
              <select
                value={group.period}
                onChange={(e) => {
                  setGroup({
                    ...group,
                    period: e.target.value as GroupOptions["period"],
                  });
                  setGroupPage(1);
                }}
              >
                <option value="day">{t("Ден")}</option>
                <option value="month">{t("Месец")}</option>
                <option value="year">{t("Година")}</option>
              </select>
            </label>
          )}
          <label>
            {t("Операција")}{" "}
            <select
              value={group.op}
              onChange={(e) =>
                setGroup({
                  ...group,
                  op: e.target.value as GroupOptions["op"],
                })
              }
            >
              <option value="count">{t("Број редици")}</option>
              {(["sum", "mean", "min", "max"] as const).map((op) => (
                <option disabled={!numbers.length} key={op} value={op}>
                  {statLabels[op]}
                </option>
              ))}
            </select>
          </label>
          {group.op !== "count" && (
            <label>
              {t("Мерка")}{" "}
              <select
                value={group.measure}
                onChange={(e) =>
                  setGroup({
                    ...group,
                    measure: e.target.value,
                  })
                }
              >
                {numbers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            {t("Missing група")}{" "}
            <select
              value={group.missing}
              onChange={(e) => {
                setGroup({
                  ...group,
                  missing: e.target.value as GroupOptions["missing"],
                });
                setGroupPage(1);
              }}
            >
              <option value="include">{t("Прикажи посебна група")}</option>
              <option value="exclude">{t("Исклучи со број")}</option>
            </select>
          </label>
        </div>
        <p>
          {t("Исклучени редици поради missing група:")} {grouped.excluded}{" "}
          {t(". Групите се подредени растечки; датумите хронолошки.")}
        </p>
        {!grouped.groups.length ? (
          <p className="ds-empty">{t("Нема групи за приказ.")}</p>
        ) : (
          <div className="table-scroll" tabIndex={0} role="region" aria-label={t("Табела со хоризонтално скролање")}>
            <table>
              <thead>
                <tr>
                  <th>{t("Група")}</th>
                  <th>{t("Редици")}</th>
                  <th>{t("Валидни n")}</th>
                  <th>{group.op}</th>
                  <th>{t("Релативна големина (апсолутна)")}</th>
                </tr>
              </thead>
              <tbody>
                {grouped.groups
                  .slice((groupPage - 1) * pageSize, groupPage * pageSize)
                  .map((g) => (
                    <tr key={JSON.stringify(g.key)}>
                      <th>
                        {g.key === null ? t("(Недостига)") : String(g.key)}
                      </th>
                      <td>{g.rows}</td>
                      <td>{g.n}</td>
                      <td>{display(g.value)}</td>
                      <td>
                        <div className="ds-bar-track" aria-hidden="true">
                          <div
                            style={{
                              width: `${(Math.abs(g.value ?? 0) / maxBar) * 100}%`,
                              background:
                                g.value !== null && g.value < 0
                                  ? "#b24a3b"
                                  : "#24756a",
                            }}
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
        <Pager
          page={groupPage}
          total={grouped.groups.length}
          onPage={setGroupPage}
        />
      </section>
      <section className="panel">
        <h3>{t("Pearson корелација")}</h3>
        <p>
          {t(
            "Избери бројчени мерки; ID и години не се избираат автоматски. Секој пар ги користи само редиците со двете валидни вредности (pairwise complete). Потребни се минимум 3 парови.",
          )}
        </p>
        <p>
          <strong>{t("Корелација не докажува причинско влијание.")}</strong>{" "}
          {t("r ја мери линеарната поврзаност, а не секој можен однос.")}
        </p>
        <fieldset className="ds-controls">
          <legend>{t("Мерки за матрицата")}</legend>
          {numbers.map((c) => (
            <label key={c.id}>
              <input
                type="checkbox"
                checked={correlation.includes(c.id)}
                onChange={(e) =>
                  setCorrelation(
                    e.target.checked
                      ? [...correlation, c.id]
                      : correlation.filter((id) => id !== c.id),
                  )
                }
              />
              {c.name}
            </label>
          ))}
        </fieldset>
        <p>{context}</p>
        {!correlation.length ? (
          <p className="ds-empty">
            {t("Избери мерки за да се пресмета матрицата.")}
          </p>
        ) : (
          <div className="table-scroll" tabIndex={0} role="region" aria-label={t("Табела со хоризонтално скролање")}>
            <table className="ds-matrix">
              <caption>
                {t("r од −1 (црвено) до +1 (сино); N/A = недостапно")}
              </caption>
              <thead>
                <tr>
                  <th>{t("Мерка")}</th>
                  {correlation.map((id) => (
                    <th key={id}>
                      {dataset.columns.find((c) => c.id === id)!.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {correlation.map((id, i) => (
                  <tr key={id}>
                    <th>{dataset.columns.find((c) => c.id === id)!.name}</th>
                    {matrix[i].map((p, j) => (
                      <td
                        key={j}
                        style={{
                          background:
                            p.r === null
                              ? "#f3f4f6"
                              : `hsl(${p.r < 0 ? 5 : 210} 65% ${96 - Math.abs(p.r) * 22}%)`,
                        }}
                      >
                        <strong>{p.r === null ? "N/A" : display(p.r)}</strong>
                        <br />
                        <small>
                          {t("n=")} {p.n}
                          {p.reason ? ` · ${p.reason}` : ""}
                        </small>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
