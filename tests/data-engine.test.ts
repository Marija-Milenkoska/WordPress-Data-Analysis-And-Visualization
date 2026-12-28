import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  profile,
  transform,
  fingerprint,
  replay,
  filterRows,
  groupRows,
  statistics,
  pearson,
} from "../frontend/data-engine";
import { parseCSV, convertTable, type Format } from "../frontend/import";
import { validate, type Dataset } from "../frontend/contracts";
const d: Dataset = {
  schemaVersion: 1,
  title: "Fixture",
  columns: [
    { id: "c_group", name: "Група", type: "category", nullable: true },
    { id: "c_date", name: "Датум", type: "date", nullable: true },
    { id: "c_x", name: "X", type: "number", nullable: true },
    { id: "c_y", name: "Y", type: "number", nullable: true },
  ],
  rows: [
    { c_group: " A ", c_date: "2024-02-01", c_x: -2, c_y: 4 },
    { c_group: "B", c_date: "2023-12-31", c_x: 0, c_y: 0 },
    { c_group: " A ", c_date: "2024-02-01", c_x: -2, c_y: 4 },
    { c_group: null, c_date: null, c_x: null, c_y: 8 },
    { c_group: "A", c_date: "2024-01-15", c_x: 4, c_y: null },
    { c_group: "B", c_date: "2024-02-29", c_x: null, c_y: 8 },
  ],
  invalidCells: [{ columnId: "c_x", rows: [5] }],
};
const hash = "a".repeat(64);
describe("whole-dataset profile and provenance", () => {
  it("counts all rows, duplicates, missing versus invalid, zero and distinct", () => {
    const p = profile(d);
    expect(p.duplicates).toBe(1);
    expect(p.rows).toBe(6);
    expect(p.fields[2]).toMatchObject({
      missing: 1,
      invalid: 1,
      distinct: 3,
      min: -2,
      max: 4,
    });
    expect(p.fields[1].min).toBe("2023-12-31");
  });
  it("profiles beyond page one without changing input", () => {
    const source = structuredClone(d);
    source.rows = Array.from({ length: 45 }, (_, i) => ({
      ...d.rows[0],
      c_x: i,
    }));
    delete source.invalidCells;
    const before = JSON.stringify(source);
    expect(profile(source).fields[2].max).toBe(44);
    expect(profile(source).fields[2].distinct).toBe(45);
    expect(JSON.stringify(source)).toBe(before);
  });
  it("retains invalid provenance beyond the first 100 error messages", () => {
    const raw = parseCSV("x\n" + Array(150).fill("bad").join("\n"));
    const f: Format = {
      type: "number",
      decimal: ".",
      thousands: "",
      dateFormat: "ISO",
    };
    const converted = convertTable(raw, [f], "Invalid", true);
    expect(converted.issues).toHaveLength(100);
    expect(profile(converted.dataset).fields[0]).toMatchObject({
      invalid: 150,
      missing: 0,
    });
    expect(validate("Dataset", converted.dataset)).toEqual([]);
  });
  it("provides a documented CSV with independently known answers", () => {
    const raw = parseCSV(readFileSync("fixtures/analysis-quality.csv", "utf8"));
    const types = [
      "text",
      "category",
      "date",
      "number",
      "number",
      "number",
    ] as const;
    const converted = convertTable(
      raw,
      types.map((type) => ({
        type,
        decimal: ".",
        thousands: "",
        dateFormat: "ISO",
      })),
      "Analysis",
      true,
    );
    expect(profile(converted.dataset).duplicates).toBe(1);
    expect(profile(converted.dataset).fields[3]).toMatchObject({
      invalid: 1,
      missing: 1,
      min: -2,
      max: 4,
    });
    expect(statistics(converted.dataset.rows.map((r) => r.c_4))).toMatchObject({
      n: 4,
      sum: 0,
      mean: 0,
      median: -1,
    });
  });
});
describe("explicit reproducible preparation", () => {
  it("trims only chosen text without mutating source or removing negatives", () => {
    const result = transform(d, { op: "trim", columnIds: ["c_group"] }, hash);
    expect(result.rows[0].c_group).toBe("A");
    expect(d.rows[0].c_group).toBe(" A ");
    expect(result.rows[0].c_x).toBe(-2);
    expect(result.preparation?.operations).toHaveLength(1);
  });
  it("renames with stable IDs and rejects duplicate names or numeric trim", () => {
    expect(
      transform(d, { op: "rename", columnIds: ["c_x"], name: "Measure" }, hash)
        .columns[2].id,
    ).toBe("c_x");
    expect(() =>
      transform(d, { op: "rename", columnIds: ["c_x"], name: "Y" }, hash),
    ).toThrow();
    expect(() =>
      transform(d, { op: "trim", columnIds: ["c_x"] }, hash),
    ).toThrow();
  });
  it("excludes columns and their provenance but not remaining cells", () => {
    const result = transform(d, { op: "exclude", columnIds: ["c_x"] }, hash);
    expect(result.columns).toHaveLength(3);
    expect(result.rows[0]).not.toHaveProperty("c_x");
    expect(result.invalidCells).toEqual([]);
    expect(() =>
      transform(
        d,
        { op: "exclude", columnIds: d.columns.map((c) => c.id) },
        hash,
      ),
    ).toThrow();
  });
  it("removes duplicates and remaps invalid row coordinates", () => {
    const result = transform(d, { op: "deduplicate", columnIds: [] }, hash);
    expect(result.rows).toHaveLength(5);
    expect(result.invalidCells).toEqual([{ columnId: "c_x", rows: [4] }]);
  });
  it("excludes rows missing any chosen column, preserves zero", () => {
    const result = transform(
      d,
      { op: "drop-missing", columnIds: ["c_x", "c_y"] },
      hash,
    );
    expect(result.rows.map((r) => r.c_x)).toEqual([-2, 0, -2]);
    expect(result.invalidCells).toEqual([]);
    expect(() =>
      transform(
        { ...d, rows: [d.rows[3]], invalidCells: [] },
        { op: "drop-missing", columnIds: ["c_x"] },
        hash,
      ),
    ).toThrow("сите редици");
  });
  it("replays the operation log against a fingerprinted source, rejecting wrong sources", async () => {
    const fp = await fingerprint(d);
    const one = transform(d, { op: "trim", columnIds: ["c_group"] }, fp);
    const two = transform(one, { op: "deduplicate", columnIds: [] }, fp);
    expect(await replay(d, two.preparation!)).toEqual(two);
    await expect(
      replay({ ...d, rows: d.rows.slice(1) }, two.preparation!),
    ).rejects.toThrow("fingerprint");
    expect(await fingerprint({ ...d, title: "A different title" })).toBe(fp);
    expect(await fingerprint(d)).not.toBe(await fingerprint(one));
  });
  it("replaying a prefix supports undo and reset without source mutation", async () => {
    const fp = await fingerprint(d),
      op = { op: "trim" as const, columnIds: ["c_group"] };
    const one = transform(d, op, fp),
      two = transform(one, { op: "exclude", columnIds: ["c_y"] }, fp);
    expect(await replay(d, { ...two.preparation!, operations: [op] })).toEqual(
      one,
    );
    expect(await replay(d, { ...two.preparation!, operations: [] })).toEqual(d);
  });
});
describe("shared filtering and grouping", () => {
  it("uses inclusive numeric bounds, OR categories, AND filters", () => {
    expect(
      filterRows(d, [
        { columnId: "c_x", op: "range", min: -2, max: 0 },
        { columnId: "c_group", op: "in", values: [" A ", "B"] },
      ]),
    ).toHaveLength(3);
    expect(
      filterRows(d, [
        { columnId: "c_group", op: "in", values: ["B"] },
        { columnId: "c_x", op: "range", min: 0, max: 0 },
      ]),
    ).toEqual([d.rows[1]]);
  });
  it("handles case-insensitive contains, date boundaries, null and clear", () => {
    expect(
      filterRows(d, [{ columnId: "c_group", op: "contains", values: ["a"] }]),
    ).toHaveLength(3);
    expect(
      filterRows(d, [
        {
          columnId: "c_date",
          op: "range",
          min: "2024-02-01",
          max: "2024-02-29",
        },
      ]),
    ).toHaveLength(3);
    expect(filterRows(d, [{ columnId: "c_x", op: "is-missing" }])).toHaveLength(
      2,
    );
    expect(filterRows(d, [])).toEqual(d.rows);
    expect(
      filterRows(d, [{ columnId: "c_x", op: "range", min: 100, max: 200 }]),
    ).toEqual([]);
  });
  it("rejects invalid range and unknown columns", () => {
    expect(() =>
      filterRows(d, [{ columnId: "c_x", op: "range", min: 4, max: 1 }]),
    ).toThrow();
    expect(() =>
      filterRows(d, [{ columnId: "c_bad", op: "is-missing" }]),
    ).toThrow();
  });
  it("groups dates chronologically and counts excluded missing groups", () => {
    const g = groupRows(d, d.rows, {
      columnId: "c_date",
      period: "month",
      missing: "exclude",
      op: "sum",
      measure: "c_x",
    });
    expect(g.excluded).toBe(1);
    expect(g.groups.map((g) => [g.key, g.value, g.n])).toEqual([
      ["2023-12", 0, 1],
      ["2024-01", 4, 1],
      ["2024-02", -4, 2],
    ]);
    expect(
      groupRows(d, d.rows, {
        columnId: "c_date",
        period: "year",
        missing: "include",
        op: "count",
      }).groups.map((g) => g.key),
    ).toEqual(["2023", "2024", null]);
  });
  it("uses identical filtered subset for table, numeric measures and groups", () => {
    const rows = filterRows(d, [
      { columnId: "c_group", op: "in", values: ["B"] },
    ]);
    const g = groupRows(d, rows, {
      columnId: "c_group",
      period: "day",
      missing: "include",
      op: "mean",
      measure: "c_x",
    });
    expect(rows).toHaveLength(2);
    expect(statistics(rows.map((r) => r.c_x)).n).toBe(1);
    expect(g.groups[0]).toMatchObject({ rows: 2, n: 1, value: 0 });
    expect(
      groupRows(d, [], {
        columnId: "c_group",
        period: "day",
        missing: "include",
        op: "count",
      }).groups,
    ).toEqual([]);
  });
});
describe("statistics with hand calculated fixtures", () => {
  it("retains cancellation and small variance around a large offset", () => {
    expect(statistics([1e16, 1, -1e16]).sum).toBeCloseTo(1, 12);
    expect(statistics([1e12 + 1, 1e12 + 2, 1e12 + 3]).stddev).toBeCloseTo(
      1,
      12,
    );
  });
  it("calculates negative, zero, even median and sample deviation", () => {
    const s = statistics([-2, 0, 2, 4, null]);
    expect(s).toMatchObject({
      n: 4,
      sum: 4,
      mean: 1,
      median: 1,
      min: -2,
      max: 4,
    });
    expect(s.stddev).toBeCloseTo(Math.sqrt(20 / 3), 12);
  });
  it("handles odd median, one value and no values explicitly", () => {
    expect(statistics([5, 1, 3]).median).toBe(3);
    expect(statistics([0])).toMatchObject({
      n: 1,
      sum: 0,
      mean: 0,
      median: 0,
      stddev: null,
    });
    expect(statistics([null])).toEqual({
      n: 0,
      sum: null,
      mean: null,
      median: null,
      min: null,
      max: null,
      stddev: null,
    });
  });
  it("never emits Infinity/NaN and avoids avoidable overflow", () => {
    const s = statistics([1e308, 1e308]);
    expect(s.sum).toBeNull();
    expect(s.mean).toBe(1e308);
    expect(s.median).toBe(1e308);
    expect(s.stddev).toBe(0);
    expect(statistics([1e308, -1e308]).mean).toBe(0);
    expect(
      Object.values(statistics([Infinity, NaN, null])).every(
        (v) => v === null || Number.isFinite(v),
      ),
    ).toBe(true);
  });
});
describe("Pearson pairwise complete observations", () => {
  it("retains correlation around a large common offset", () => {
    const data = [
      { x: 1e12 + 1, y: 1e12 + 1 },
      { x: 1e12 + 2, y: 1e12 + 3 },
      { x: 1e12 + 3, y: 1e12 + 2 },
    ];
    expect(pearson(data, "x", "y").r).toBeCloseTo(0.5, 12);
  });
  const rows = (x: (number | null)[], y: (number | null)[]) =>
    x.map((v, i) => ({ x: v, y: y[i] }));
  it("returns +1 and -1 with n", () => {
    expect(pearson(rows([1, 2, 3], [2, 4, 6]), "x", "y").r).toBeCloseTo(1, 12);
    expect(pearson(rows([1, 2, 3], [6, 4, 2]), "x", "y").r).toBeCloseTo(-1, 12);
  });
  it("matches a known middle coefficient of 0.5", () => {
    expect(pearson(rows([1, 2, 3], [1, 3, 2]), "x", "y").r).toBeCloseTo(
      0.5,
      12,
    );
  });
  it("counts complete pairs and requires three, including after filtering", () => {
    expect(
      pearson(rows([1, 2, 3, null, 5], [2, 4, 6, 8, null]), "x", "y"),
    ).toMatchObject({ n: 3 });
    expect(pearson(rows([1, 2, null], [2, 4, 6]), "x", "y")).toMatchObject({
      r: null,
      n: 2,
    });
    expect(
      pearson(
        filterRows(d, [{ columnId: "c_group", op: "in", values: ["B"] }]),
        "c_x",
        "c_y",
      ),
    ).toMatchObject({ r: null, n: 1 });
  });
  it("rejects constant columns including diagonal", () => {
    const r = rows([7, 7, 7], [1, 2, 3]);
    expect(pearson(r, "x", "y").r).toBeNull();
    expect(pearson(r, "x", "x").r).toBeNull();
  });
  it("remains finite with large values", () => {
    expect(
      pearson(rows([1e307, 2e307, 3e307], [3e307, 2e307, 1e307]), "x", "y").r,
    ).toBeCloseTo(-1, 12);
  });
});
