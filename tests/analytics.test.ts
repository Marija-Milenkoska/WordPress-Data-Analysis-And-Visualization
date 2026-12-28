import { describe, it, expect } from "vitest";
import { analyze, previewFilter } from "../frontend/analytics";
describe("prototype analytics", () => {
  it("filters table, chart and KPI consistently and restores the original", () => {
    const original = analyze(
      "Категорија,Износ\nКниги,120\nОпрема,240\nКниги,-40",
    );
    const filtered = previewFilter(original, "Книги");
    expect(filtered.values).toEqual([120, -40]);
    expect(filtered.rows).toHaveLength(2);
    expect(filtered.sum).toBe(80);
    expect(filtered.count).toBe(2);
    expect(previewFilter(original, null).sum).toBe(320);
    expect(original.rows).toHaveLength(3);
  });
  it("sums signed values and keeps Cyrillic", () => {
    const r = analyze("Име,Износ\nА,120\nБ,180\nВ,240\nГ,-40");
    expect(r.sum).toBe(500);
    expect(r.count).toBe(4);
    expect(r.column).toBe("Износ");
  });
  it("handles semicolon and quotes", () =>
    expect(analyze('name;value\n"a;b";2\nc;3').sum).toBe(5));
  it("rejects missing numbers", () =>
    expect(() => analyze("name,value\na,2\nb,", "value")).toThrow());
  it("rejects invalid CSV", () =>
    expect(() => analyze("a,b\n1,2,3")).toThrow());
  it("handles zero", () => expect(analyze("value\n0\n0").sum).toBe(0));
  it("rejects overflow", () =>
    expect(() => analyze("value\n1e308\n1e308")).toThrow());
  it("rejects empty input", () => expect(() => analyze("")).toThrow());
});
