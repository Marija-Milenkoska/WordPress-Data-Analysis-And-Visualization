import { describe, it, expect } from "vitest";
import {
  chartData,
  histogram,
  sample,
  aggregate,
} from "../frontend/chart-engine";
import { executeQuery, BoundedCache } from "../frontend/query-engine";
import { JobClient, type WorkerLike } from "../frontend/worker-client";
import {
  validate,
  type Dataset,
  type ChartConfig,
} from "../frontend/contracts";
const dataset: Dataset = {
  schemaVersion: 1,
  title: "Charts",
  columns: [
    { id: "c_cat", name: "Категорија", type: "category", nullable: true },
    { id: "c_x", name: "X", type: "number", nullable: true },
    { id: "c_y", name: "Y", type: "number", nullable: true },
    { id: "c_date", name: "Датум", type: "date", nullable: true },
  ],
  rows: [
    { c_cat: "A", c_x: -2, c_y: 2, c_date: "2024-01-01" },
    { c_cat: "A", c_x: 0, c_y: 4, c_date: "2024-01-02" },
    { c_cat: "B", c_x: 4, c_y: null, c_date: "2024-01-03" },
    { c_cat: "C", c_x: 8, c_y: 8, c_date: "2024-01-04" },
    { c_cat: "C", c_x: null, c_y: 10, c_date: null },
  ],
};
const bar: ChartConfig = {
  type: "bar",
  x: "c_cat",
  aggregation: { op: "mean", columnId: "c_x" },
  title: "Mean",
};
describe("chart engine", () => {
  it("matches aggregates with negatives, zero, and valid n", () => {
    const r = chartData(dataset, dataset.rows, bar);
    expect(r.points.map((p) => [p.x, p.y, p.n])).toEqual([
      ["A", -1, 2],
      ["B", 4, 1],
      ["C", 8, 1],
    ]);
    expect(r.missingMeasures).toBe(1);
  });
  it("count works without numeric measures and distinguishes valid count", () => {
    expect(aggregate(dataset.rows, { op: "count" })).toEqual({
      value: 5,
      n: 5,
    });
    expect(aggregate(dataset.rows, { op: "count", columnId: "c_x" })).toEqual({
      value: 4,
      n: 4,
    });
    expect(
      chartData(dataset, dataset.rows, { ...bar, aggregation: { op: "count" } })
        .points[2].y,
    ).toBe(2);
  });
  it("Other reaggregates source rows for mean and median", () => {
    const r = chartData(dataset, dataset.rows, {
      ...bar,
      topN: 1,
      other: true,
    });
    expect(r.omittedGroups).toBe(2);
    expect(r.points.find((p) => String(p.x).startsWith("Other"))).toMatchObject(
      { y: 2 / 3, n: 3, rows: 3 },
    );
    const median = chartData(dataset, dataset.rows, {
      ...bar,
      aggregation: { op: "median", columnId: "c_x" },
      topN: 1,
      other: true,
    });
    expect(median.points.find((p) => String(p.x).startsWith("Other"))?.y).toBe(
      0,
    );
  });
  it("Other label cannot collide with a real category", () => {
    const d = {
      ...dataset,
      rows: dataset.rows.map((r) => ({
        ...r,
        c_cat: r.c_cat === "C" ? "Other (останати)" : r.c_cat,
      })),
    };
    const r = chartData(d, d.rows, { ...bar, topN: 1, other: true });
    expect(new Set(r.points.map((p) => p.x)).size).toBe(r.points.length);
  });
  it("requires explicit high cardinality handling and limits series", () => {
    const d = {
      ...dataset,
      rows: Array.from({ length: 60 }, (_, i) => ({
        ...dataset.rows[0],
        c_cat: `Category ${i}`,
      })),
    };
    expect(() => chartData(d, d.rows, bar)).toThrow("Top N");
    expect(chartData(d, d.rows, { ...bar, topN: 10 }).points).toHaveLength(10);
    expect(() =>
      chartData(d, d.rows, { ...bar, series: "c_cat", topN: 10 }),
    ).toThrow("10 серии");
  });
  it("line preserves missing as null and orders dates", () => {
    const r = chartData(dataset, [...dataset.rows].reverse(), {
      type: "line",
      x: "c_date",
      aggregation: { op: "mean", columnId: "c_y" },
      title: "Line",
    });
    expect(r.excluded).toBe(1);
    expect(r.points.map((p) => p.y)).toEqual([2, 4, null, 8]);
    expect(r.points[0].x).toBe("2024-01-01");
  });
  it("scatter excludes incomplete pairs without aggregation", () => {
    const r = chartData(dataset, dataset.rows, {
      type: "scatter",
      x: "c_x",
      y: "c_y",
      title: "Scatter",
    });
    expect(r.points.map((p) => [p.x, p.y])).toEqual([
      [-2, 2],
      [0, 4],
      [8, 8],
    ]);
    expect(r.excluded).toBe(2);
  });
  it("bins include lower edges and only last upper edge", () => {
    const h = histogram([-2, 0, 2, 4, 6], 4);
    expect(h.map((p) => p.y)).toEqual([1, 1, 1, 2]);
    expect(h[0]).toMatchObject({ lower: -2, upper: 0, closed: false });
    expect(h[3].closed).toBe(true);
  });
  it("handles constant, empty, huge and overly narrow histogram ranges", () => {
    expect(histogram([7, 7], 10)[0]).toMatchObject({
      lower: 7,
      upper: 7,
      y: 2,
    });
    expect(histogram([], 10)).toEqual([]);
    expect(histogram([-1e308, 0, 1e308], 2).map((p) => p.y)).toEqual([1, 2]);
    expect(() => histogram([1, 1 + Number.EPSILON], 50)).toThrow("прецизност");
  });
  it("display reduction is explicit and full result remains intact", () => {
    const d = {
      ...dataset,
      rows: Array.from({ length: 10000 }, (_, i) => ({
        ...dataset.rows[0],
        c_x: i,
        c_y: i * 2,
      })),
    };
    const c: ChartConfig = {
      type: "scatter",
      x: "c_x",
      y: "c_y",
      title: "Large",
    };
    expect(() => chartData(d, d.rows, c)).toThrow("10000");
    const r = chartData(d, d.rows, { ...c, reduction: "sample" });
    expect(r.display).toHaveLength(1000);
    expect(r.points).toHaveLength(10000);
    expect(r.reduced).toBe(true);
    expect(r.display.at(-1)?.x).toBe(9999);
  });
  it("line sampling retains chronological order across series", () => {
    const d = {
      ...dataset,
      rows: Array.from({ length: 2400 }, (_, i) => ({
        ...dataset.rows[0],
        c_x: Math.floor(i / 2),
        c_cat: i % 2 ? "A" : "B",
      })),
    };
    const r = chartData(d, d.rows, {
      type: "line",
      x: "c_x",
      series: "c_cat",
      aggregation: { op: "count" },
      title: "Series",
      reduction: "sample",
    });
    expect(r.display.length).toBeLessThanOrEqual(1000);
    expect(r.display[0].x).toBe(0);
    expect(r.display.at(-1)?.x).toBe(1199);
  });
  it("all 10 widgets share subset and isolate failures", () => {
    const widgets = Array.from({ length: 10 }, (_, i) => ({
      id: `w_${i}`,
      kind: "kpi" as const,
      title: `KPI ${i}`,
      aggregation: { op: "sum" as const, columnId: "c_x" },
    }));
    const r = executeQuery(dataset, {
      filters: [{ columnId: "c_cat", op: "in", values: ["A"] }],
      widgets,
    });
    expect(r.indices).toEqual([0, 1]);
    expect(r.widgets.every((w) => w.kpi?.value === -2)).toBe(true);
    const bad = executeQuery(dataset, {
      filters: [],
      widgets: [
        {
          id: "w_bad",
          kind: "chart",
          title: "Bad",
          chart: { ...bar, x: "c_bad" },
        },
        widgets[0],
      ],
    });
    expect(bad.widgets[0].error).toBeTruthy();
    expect(bad.widgets[1].kpi).toBeTruthy();
  });
  it("validates correlation columns, histogram limits and non-applicable settings", () => {
    expect(
      validate(
        "Widget",
        {
          id: "w_c",
          title: "Correlation",
          kind: "correlation",
          columns: ["c_cat", "c_x"],
        },
        dataset,
      ).length,
    ).toBeGreaterThan(0);
    expect(
      validate(
        "ChartConfig",
        { type: "histogram", x: "c_x", title: "H", bins: 0 },
        dataset,
      ).length,
    ).toBeGreaterThan(0);
    expect(
      validate(
        "ChartConfig",
        { type: "scatter", x: "c_x", y: "c_y", title: "S", other: true },
        dataset,
      ).length,
    ).toBeGreaterThan(0);
  });
  it("cache bounds entries and bytes with LRU eviction", () => {
    const c = new BoundedCache<string>(2, 30);
    c.set("a", "1");
    c.set("b", "2");
    c.get("a");
    c.set("c", "3");
    expect(c.get("b")).toBeUndefined();
    expect(c.size).toBe(2);
    c.set("huge", "x".repeat(100));
    expect(c.size).toBe(2);
  });
});
class FakeWorker implements WorkerLike {
  onmessage: Worker["onmessage"] = null;
  onerror: Worker["onerror"] = null;
  onmessageerror: Worker["onmessageerror"] = null;
  sent: any[] = [];
  terminated = false;
  postMessage(m: any) {
    this.sent.push(m);
  }
  terminate() {
    this.terminated = true;
  }
  emit(m: any) {
    this.onmessage?.call(
      this as unknown as Worker,
      { data: m } as MessageEvent,
    );
  }
}
describe("latest job protocol and retry", () => {
  it("loads dataset once per worker and sends only queries afterwards", async () => {
    const w = new FakeWorker(),
      client = new JobClient(() => w, dataset, "id:1:revision:1");
    const a = client.run({ type: "query", query: { filters: [] } });
    const id = w.sent[0].id;
    w.emit({ id, type: "ready" });
    w.emit({ id, type: "result", result: 1 });
    expect(await a).toBe(1);
    const b = client.run({ type: "query", query: { filters: [] } });
    w.emit({ id: w.sent.at(-1).id, type: "result", result: 2 });
    expect(await b).toBe(2);
    expect(w.sent.filter((m) => m.type === "init")).toHaveLength(1);
    client.dispose();
  });
  it("terminates stale jobs and ignores late events", async () => {
    const workers: FakeWorker[] = [];
    const client = new JobClient(
      () => {
        const w = new FakeWorker();
        workers.push(w);
        return w;
      },
      dataset,
      "revision:1",
    );
    const first = client.run({ type: "query" }).catch((e) => e.message);
    const old = workers[0],
      oldId = old.sent[0].id;
    const second = client.run({ type: "query" });
    expect(old.terminated).toBe(true);
    old.emit({ id: oldId, type: "result", result: "stale" });
    const next = workers[1],
      id = next.sent[0].id;
    next.emit({ id, type: "ready" });
    next.emit({ id, type: "result", result: "fresh" });
    expect(await second).toBe("fresh");
    expect(await first).toContain("откажана");
    client.dispose();
  });
  it("cancel and crash permit retry without refresh", async () => {
    const workers: FakeWorker[] = [];
    const client = new JobClient(
      () => {
        const w = new FakeWorker();
        workers.push(w);
        return w;
      },
      dataset,
      "1",
    );
    const cancelled = client.run({}).catch((e) => e.message);
    client.cancel();
    expect(await cancelled).toContain("откажана");
    const crashed = client.run({}).catch((e) => e.message);
    workers[1].onerror?.call(workers[1] as unknown as Worker, {} as ErrorEvent);
    expect(await crashed).toContain("Worker");
    const retry = client.run({});
    const w = workers[2],
      id = w.sent[0].id;
    w.emit({ id, type: "ready" });
    w.emit({ id, type: "result", result: "OK" });
    expect(await retry).toBe("OK");
    client.dispose();
  });
  it("surfaces progress and structured errors without false success", async () => {
    const w = new FakeWorker(),
      client = new JobClient(() => w, dataset, "1"),
      progress: number[] = [];
    const result = client
      .run({}, (p) => progress.push(p))
      .catch((e) => e.message);
    const id = w.sent[0].id;
    w.emit({ id, type: "progress", progress: 30, stage: "test" });
    w.emit({ id, type: "error", error: { code: "test", message: "Invalid" } });
    expect(await result).toBe("Invalid");
    expect(progress).toEqual([30]);
    client.dispose();
  });
});
