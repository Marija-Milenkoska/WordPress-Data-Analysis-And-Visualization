import { t, format } from "./i18n";
import React, { useState } from "react";
import { validate, type Dataset, type Filter, type Cell } from "./contracts";
export default function FilterControls({
  dataset,
  filters,
  onChange,
}: {
  dataset: Dataset;
  filters: Filter[];
  onChange: (f: Filter[]) => void;
}) {
  const [column, setColumn] = useState(dataset.columns[0].id),
    [op, setOp] = useState<Filter["op"]>("in");
  const [values, setValues] = useState<string[]>([]),
    [text, setText] = useState(""),
    [min, setMin] = useState(""),
    [max, setMax] = useState(""),
    [error, setError] = useState("");
  const c = dataset.columns.find((c) => c.id === column)!;
  const allowed: Filter["op"][] = [
    "in",
    "is-missing",
    ...(["number", "date"].includes(c.type)
      ? ["range" as const]
      : ["text", "category"].includes(c.type)
        ? ["contains" as const]
        : []),
  ];
  const active = allowed.includes(op) ? op : allowed[0];
  function add() {
    const f: Filter = {
      columnId: column,
      op: active,
    };
    if (active === "in") f.values = values.map((v) => JSON.parse(v) as Cell);
    if (active === "contains") f.values = [text];
    if (active === "range") {
      if (!min || !max) {
        setError(t("Внеси две граници."));
        return;
      }
      f.min = c.type === "number" ? Number(min) : min;
      f.max = c.type === "number" ? Number(max) : max;
    }
    const errors = validate("Filter", f, dataset);
    if (errors.length || filters.length >= 20) {
      setError(errors[0]?.message ?? t("Најмногу 20 филтри."));
      return;
    }
    setError("");
    onChange([...filters, f]);
  }
  return (
    <section className="ds-filter-controls">
      <p>{t("AND меѓу филтри · OR меѓу категории · вклучени граници")}</p>
      <div className="ds-controls">
        <label>
          {t("Колона за global филтер")}{" "}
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
          {t("Global услов")}{" "}
          <select
            value={active}
            onChange={(e) => setOp(e.target.value as Filter["op"])}
          >
            {allowed.map((v) => (
              <option key={v} value={v}>
                {
                  {
                    in: t("Една од вредностите"),
                    "is-missing": t("Недостига"),
                    range: t("Интервал"),
                    contains: t("Содржи"),
                  }[v]
                }
              </option>
            ))}
          </select>
        </label>
        {active === "in" && (
          <label>
            {t("Global вредности")}{" "}
            <select
              multiple
              value={values}
              onChange={(e) =>
                setValues(Array.from(e.target.selectedOptions, (o) => o.value))
              }
            >
              {[
                ...new Set(dataset.rows.map((r) => JSON.stringify(r[column]))),
              ].map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </label>
        )}
        {active === "contains" && (
          <label>
            {t("Global текст")}{" "}
            <input value={text} onChange={(e) => setText(e.target.value)} />
          </label>
        )}
        {active === "range" && (
          <>
            <label>
              {t("Global од")}{" "}
              <input
                type={c.type === "date" ? "date" : "number"}
                step="any"
                value={min}
                onChange={(e) => setMin(e.target.value)}
              />
            </label>
            <label>
              {t("Global до")}{" "}
              <input
                type={c.type === "date" ? "date" : "number"}
                step="any"
                value={max}
                onChange={(e) => setMax(e.target.value)}
              />
            </label>
          </>
        )}
        <button onClick={add}>{t("Додај global филтер")}</button>
        <button disabled={!filters.length} onClick={() => onChange([])}>
          {t("Исчисти global филтри")}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      <ul>
        {filters.map((f, i) => (
          <li key={i}>
            {dataset.columns.find((c) => c.id === f.columnId)?.name}: {f.op}{" "}
            {f.values?.map((v) => JSON.stringify(v)).join(" / ")}{" "}
            {f.op === "range" ? `${f.min} → ${f.max}` : ""}{" "}
            <button
              aria-label={format("Отстрани global филтер %1$s", i + 1)}
              onClick={() => onChange(filters.filter((_, j) => j !== i))}
            >
              ×
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
