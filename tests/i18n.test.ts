import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { t, format, setMessages, getLanguage } from "../frontend/i18n";
import { display, statistics } from "../frontend/data-engine";
import { datasetCsv } from "../frontend/export";
import { parseCSV } from "../frontend/import";
import type { Dataset } from "../frontend/contracts";

const read = (name: string) =>
  JSON.parse(
    readFileSync(`plugin/datascope-wp/languages/${name}.json`, "utf8"),
  );
const en = read("en"),
  mk = read("mk"),
  messages: string[] = read("messages");
afterEach(() => setMessages());
describe("interface languages", () => {
  it("covers every extracted message in both languages and preserves placeholders", () => {
    const slots = (s: string) => (s.match(/%\d+\$[sdf]/g) || []).sort();
    for (const source of messages) {
      for (const catalog of [en, mk]) {
        expect(catalog[source], source).toBeTruthy();
        expect(slots(catalog[source]), source).toEqual(slots(source));
      }
      expect(en[source], source).not.toMatch(/[\u0400-\u04ff]/);
    }
  });
  it("translates messages and positional arguments in either direction", () => {
    setMessages(en, "en");
    expect(getLanguage()).toBe("en");
    expect(t("Внеси CSV")).toBe("Import CSV");
    expect(format("Отстрани филтер %1$s", 2)).toBe("Remove filter 2");
    expect(() => parseCSV("a,b\nx,1,2")).toThrow(
      "Record 2: expected 2 fields, received 3",
    );
    setMessages(mk, "mk");
    expect(t("Внеси CSV")).toBe("Внеси CSV");
    expect(t("Save settings")).toBe("Зачувај поставки");
    expect(() => parseCSV("a,b\nx,1,2")).toThrow("Запис 2");
  });
  it("changes numeric presentation without changing data, statistics, or exported cells", () => {
    const dataset: Dataset = {
      schemaVersion: 1,
      title: "Продажба / Sales",
      columns: [
        { id: "c_1", name: "Приход", type: "number", nullable: false },
        { id: "c_2", name: "Category", type: "text", nullable: false },
      ],
      rows: [{ c_1: 1234.5, c_2: "Внеси CSV" }],
    };
    const before = JSON.stringify(dataset),
      csv = datasetCsv(dataset, [0]),
      stats = statistics([1234.5]);
    setMessages(en, "en");
    expect(display(1234.5)).toBe("1,234.5");
    expect(display("Внеси CSV")).toBe("Внеси CSV");
    expect(display(null)).toBe("No data");
    expect(datasetCsv(dataset, [0])).toBe(csv);
    expect(statistics([1234.5])).toEqual(stats);
    setMessages(mk, "mk");
    expect(display(1234.5)).toBe(new Intl.NumberFormat("mk").format(1234.5));
    expect(datasetCsv(dataset, [0])).toBe(csv);
    expect(JSON.stringify(dataset)).toBe(before);
  });
});
