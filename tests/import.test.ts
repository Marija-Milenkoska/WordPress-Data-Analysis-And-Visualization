import { describe, it, expect } from "vitest";
import {
  parseCSV,
  suggestFormat,
  convertTable,
  convertValue,
  numberValue,
  type Format,
} from "../frontend/import";
const text: Format = {
  type: "text",
  decimal: ".",
  thousands: "",
  dateFormat: "ISO",
};
describe("CSV wizard", () => {
  it("reads BOM, Cyrillic, quoted delimiter and embedded newline", () => {
    const r = parseCSV('\uFEFFИме;Износ\r\n"А;Б\nВ";2\r\nГ;3', ";");
    expect(r.headers).toEqual(["Име", "Износ"]);
    expect(r.rows[0]).toEqual(["А;Б\nВ", "2"]);
  });
  it("reads tabs", () =>
    expect(parseCSV("a\tb\nx\t1", "\t").rows[0]).toEqual(["x", "1"]));
  it("rejects field count with record number", () =>
    expect(() => parseCSV("a,b\nx,1\ny,2,3")).toThrow("Запис 3"));
  it("rejects malformed quotes", () =>
    expect(() => parseCSV('a,b\n"x,1')).toThrow());
  it("rejects empty header", () =>
    expect(() => parseCSV("a,\nx,1")).toThrow("Header"));
  it("proposes unique names without colliding with existing suffixes", () => {
    const r = parseCSV("a,a,a_2\nx,y,z");
    expect(r.proposedHeaders).toEqual(["a", "a_3", "a_2"]);
    expect(() => convertTable(r, [text, text, text], "Test", false)).toThrow();
    expect(
      convertTable(r, [text, text, text], "Test", true).dataset.columns[1].name,
    ).toBe("a_3");
  });
  it("enforces row limit while parsing", () =>
    expect(() => parseCSV("a\n" + Array(10001).fill("x").join("\n"))).toThrow(
      "10.000",
    ));
  it("enforces byte and column limits", () => {
    expect(() => parseCSV("a\n" + "x".repeat(5 * 1024 * 1024))).toThrow(
      "5 MiB",
    );
    expect(() =>
      parseCSV(
        Array.from({ length: 31 }, (_, i) => `c${i}`).join(",") +
          "\n" +
          Array(31).fill("x").join(","),
      ),
    ).toThrow("1–30");
  });
  it("rejects malformed UTF-8 without replacement characters", () =>
    expect(() =>
      new TextDecoder("utf-8", { fatal: true }).decode(
        new Uint8Array([0xc3, 0x28]),
      ),
    ).toThrow());
});
describe("explicit types and locale", () => {
  it("keeps leading zero IDs as text", () => {
    expect(suggestFormat(["00123", "00456"]).type).toBe("text");
    expect(convertValue("00123", text)).toBe("00123");
  });
  it("does not guess ambiguous dates or convert years to dates", () => {
    expect(suggestFormat(["01/02/2024"]).type).toBe("text");
    expect(suggestFormat(["2024", "2025"]).type).toBe("number");
  });
  it("parses grouped decimal comma and rejects invalid grouping", () => {
    expect(numberValue("1.234,56", ",", ".")).toBe(1234.56);
    expect(() => numberValue("12.34,56", ",", ".")).toThrow();
    expect(() => numberValue("1,2", ",", ",")).toThrow();
  });
  it("rejects NaN, Infinity, overflow and hexadecimal", () => {
    for (const v of ["NaN", "Infinity", "1e999", "0xff"])
      expect(() => numberValue(v, ".", "")).toThrow();
  });
  it("validates dates and explicit DMY/MDY", () => {
    expect(
      convertValue("01/02/2024", { ...text, type: "date", dateFormat: "DMY" }),
    ).toBe("2024-02-01");
    expect(
      convertValue("01/02/2024", { ...text, type: "date", dateFormat: "MDY" }),
    ).toBe("2024-01-02");
    for (const v of ["2023-02-29", "2024-13-01", "2024-02-01T00:00:00Z"])
      expect(() => convertValue(v, { ...text, type: "date" })).toThrow();
  });
  it("reports invalid count separately from missing and preserves zero/false", () => {
    const r = parseCSV("a,b\n0,false\n,TRUE\noops,no");
    const c = convertTable(
      r,
      [
        { ...text, type: "number" },
        { ...text, type: "boolean" },
      ],
      "Test",
      true,
    );
    expect(c.invalidCount).toBe(2);
    expect(c.missingCount).toBe(1);
    expect(c.dataset.rows[0]).toEqual({ c_1: 0, c_2: false });
    expect(c.issues[0].row).toBe(4);
  });
});
