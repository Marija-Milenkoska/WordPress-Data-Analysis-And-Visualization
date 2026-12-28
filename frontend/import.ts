import { t, format } from "./i18n";
import Papa from "papaparse";
import {
  validDate,
  type ColumnSchema,
  type Dataset,
  type Cell,
} from "./contracts";
export const LIMITS = {
  bytes: 5 * 1024 * 1024,
  rows: 10000,
  columns: 30,
};
export type RawTable = {
  headers: string[];
  proposedHeaders: string[];
  rows: string[][];
  duplicateHeaders: boolean;
  delimiter: string;
};
export type Format = {
  type: ColumnSchema["type"];
  decimal: "." | ",";
  thousands: "" | "." | "," | " ";
  dateFormat: "ISO" | "DMY" | "MDY";
};
export type Conversion = {
  dataset: Dataset;
  invalidCount: number;
  missingCount: number;
  issues: {
    row: number;
    column: string;
    value: string;
    reason: string;
  }[];
};
export function parseCSV(
  csv: string,
  delimiter = ",",
  progress?: (n: number) => void,
): RawTable {
  if (new TextEncoder().encode(csv).byteLength > LIMITS.bytes)
    throw Error(t("CSV е поголем од 5 MiB. Избери помала датотека."));
  if (![",", ";", "\t"].includes(delimiter))
    throw Error(t("Избери comma, semicolon или tab."));
  const rows: string[][] = [];
  let headers: string[] = [];
  let record = 0;
  let failure = "";
  Papa.parse<string[]>(csv.replace(/^\uFEFF/, ""), {
    delimiter,
    skipEmptyLines: true,
    step(result, parser) {
      record++;
      if (record % 500 === 0)
        progress?.(Math.min(90, 5 + (record / 10000) * 85));
      if (result.errors.length) {
        failure = format(
          "Запис %1$s: %2$s. Провери наводници и разделувач.",
          record,
          result.errors[0].message,
        );
        parser.abort();
        return;
      }
      const values = result.data;
      if (record === 1) {
        headers = values.map((v) => v.trim());
        if (
          !headers.length ||
          headers.length > LIMITS.columns ||
          headers.some((v) => !v)
        ) {
          failure = t(
            "Header запис 1: потребни се 1–30 непразни имиња на колони.",
          );
          parser.abort();
        }
        return;
      }
      if (values.length !== headers.length) {
        failure = format(
          "Запис %1$s: очекувани %2$s полиња, добиени %3$s. Провери го разделувачот.",
          record,
          headers.length,
          values.length,
        );
        parser.abort();
        return;
      }
      if (rows.length >= LIMITS.rows) {
        failure = t("Надминат лимит од 10.000 редици. Подели ја датотеката.");
        parser.abort();
        return;
      }
      rows.push(values);
    },
  });
  if (failure) throw Error(failure);
  if (!rows.length)
    throw Error(
      t("CSV нема податочни редици. Додај header и најмалку една редица."),
    );
  const used = new Set<string>();
  const reserved = new Set(headers);
  const proposedHeaders = headers.map((name) => {
    let candidate = name;
    let suffix = 2;
    while (used.has(candidate)) {
      candidate = `${name}_${suffix++}`;
      while (reserved.has(candidate)) candidate = `${name}_${suffix++}`;
    }
    used.add(candidate);
    return candidate;
  });
  return {
    headers,
    proposedHeaders,
    rows,
    delimiter,
    duplicateHeaders: new Set(headers).size !== headers.length,
  };
}
export function suggestFormat(values: string[]): Format {
  const nonempty = values.filter((v) => v.trim() !== "");
  let type: Format["type"] = "text";
  if (
    nonempty.length &&
    nonempty.every((v) => /^(true|false)$/i.test(v.trim()))
  )
    type = "boolean";
  else if (nonempty.length && nonempty.every((v) => validDate(v.trim())))
    type = "date";
  else if (
    nonempty.length &&
    !nonempty.some((v) => /^[-+]?0\d/.test(v.trim())) &&
    nonempty.every((v) => {
      try {
        numberValue(v, ".", "");
        return true;
      } catch {
        return false;
      }
    })
  )
    type = "number";
  else if (
    nonempty.length &&
    new Set(nonempty).size <= Math.min(20, nonempty.length / 2)
  )
    type = "category";
  return {
    type,
    decimal: ".",
    thousands: "",
    dateFormat: "ISO",
  };
}
export function numberValue(
  raw: string,
  decimal: string,
  thousands: string,
): number {
  if (decimal === thousands)
    throw Error(
      t("Децималниот и илјадарскиот разделувач мора да се различни."),
    );
  const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const group = thousands
    ? `(?:\\d+|\\d{1,3}(?:${escape(thousands)}\\d{3})+)`
    : "\\d+";
  const pattern = new RegExp(
    `^[+-]?${group}(?:${escape(decimal)}\\d+)?(?:[eE][+-]?\\d+)?$`,
  );
  let value = raw.trim();
  if (!pattern.test(value))
    throw Error(t("Бројот не одговара на избраните разделувачи."));
  if (thousands) value = value.split(thousands).join("");
  const result = Number(value.replace(decimal, "."));
  if (!Number.isFinite(result))
    throw Error(t("Потребен е конечен број; Infinity/NaN не се дозволени."));
  return result;
}
export function convertValue(raw: string, format: Format): Cell {
  if (raw.trim() === "") return null;
  if (format.type === "text" || format.type === "category") return raw;
  if (format.type === "number")
    return numberValue(raw, format.decimal, format.thousands);
  if (format.type === "boolean") {
    if (/^(true|false)$/i.test(raw.trim()))
      return raw.trim().toLowerCase() === "true";
    throw Error(t("Boolean прифаќа true/false."));
  }
  let value = raw.trim();
  if (format.dateFormat !== "ISO") {
    const parts = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
    if (!parts)
      throw Error(t("Избери DD/MM/YYYY или MM/DD/YYYY за овој датум."));
    value = `${parts[3]}-${format.dateFormat === "DMY" ? parts[2] : parts[1]}-${format.dateFormat === "DMY" ? parts[1] : parts[2]}`;
  }
  if (!validDate(value))
    throw Error(
      t(
        "Невалиден date-only датум. Време/временска зона не се поддржани; задржи text.",
      ),
    );
  return value;
}
export function convertTable(
  raw: RawTable,
  formats: Format[],
  title: string,
  acceptHeaders: boolean,
  progress?: (n: number) => void,
): Conversion {
  if (raw.duplicateHeaders && !acceptHeaders)
    throw Error(t("Потврди ги предложените уникатни имиња."));
  if (formats.length !== raw.headers.length)
    throw Error(t("Потврди тип за секоја колона."));
  const columns: ColumnSchema[] = raw.proposedHeaders.map((name, i) => ({
    id: `c_${i + 1}`,
    name,
    type: formats[i].type,
    nullable: true,
  }));
  let invalidCount = 0,
    missingCount = 0;
  const issues: Conversion["issues"] = [];
  const invalidCells = columns.map((c) => ({
    columnId: c.id,
    rows: [] as number[],
  }));
  const rows = raw.rows.map((row, index) => {
    if (index % 500 === 0) progress?.(5 + (index / raw.rows.length) * 85);
    return Object.fromEntries(
      row.map((value, i) => {
        try {
          const typed = convertValue(value, formats[i]);
          if (typed === null) missingCount++;
          return [columns[i].id, typed];
        } catch (error) {
          invalidCount++;
          invalidCells[i].rows.push(index);
          if (issues.length < 100)
            issues.push({
              row: index + 2,
              column: columns[i].name,
              value,
              reason: (error as Error).message,
            });
          return [columns[i].id, null];
        }
      }),
    );
  });
  return {
    dataset: {
      schemaVersion: 1,
      title,
      columns,
      rows,
      invalidCells: invalidCells.filter((c) => c.rows.length),
    },
    invalidCount,
    missingCount,
    issues,
  };
}
