import { describe, it, expect } from "vitest";
import fixtures from "../fixtures/contracts/cases.json";
import { validate, type Dataset } from "../frontend/contracts";
describe("shared contracts", () => {
  for (const c of fixtures.cases)
    it(c.name, () => {
      expect(
        validate(
          c.kind as Parameters<typeof validate>[0],
          c.value,
          fixtures.dataset as Dataset,
        ).length === 0,
      ).toBe(c.valid);
    });
  it("rename does not change column references", () => {
    const d = structuredClone(fixtures.dataset) as Dataset;
    d.columns[0].name = "Нов наслов";
    expect(validate("DashboardConfig", fixtures.dashboard, d)).toEqual([]);
  });
  it("rejects non-finite numbers and identifies field", () => {
    const d = structuredClone(fixtures.dataset) as Dataset;
    d.rows[0].c_value = Infinity;
    expect(validate("Dataset", d)[0].path).toBe("$.rows[0].c_value");
  });
  it("rejects inherited property names as unknown fields", () => {
    const d = JSON.parse(JSON.stringify(fixtures.dataset));
    Object.defineProperty(d, "constructor", { value: true, enumerable: true });
    Object.defineProperty(d, "__proto__", { value: {}, enumerable: true });
    expect(validate("Dataset", d).map((e) => e.path)).toEqual([
      "$.constructor",
      "$.__proto__",
    ]);
  });
});
