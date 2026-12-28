import { parseCSV, convertTable, type Format } from "../frontend/import";
import { profile } from "../frontend/data-engine";
import { JobClient } from "../frontend/worker-client";
import { api } from "../frontend/api";
import type { Dataset, Widget } from "../frontend/contracts";
export { renderBenchmark } from "./render-benchmark";
export async function benchmark() {
  const runs = [];
  for (const size of [100, 1000, 10000])
    for (const worst of [false, true])
      for (let repeat = 0; repeat < 5; repeat++) {
        const header = Array.from(
          { length: 30 },
          (_, i) => "Column " + (i + 1),
        );
        const rows = Array.from({ length: size }, (_, r) =>
          Array.from({ length: 30 }, (_, c) =>
            c === 0
              ? worst
                ? `unique-${r}-` + "Ж".repeat(45)
                : "group-" + (r % 10)
              : worst && (r + c) % 7 === 0
                ? ""
                : String(((r * c) % 1000) - 500),
          ),
        );
        const csv = [header.join(","), ...rows.map((r) => r.join(","))].join(
          "\n",
        );
        const bytes = new TextEncoder().encode(csv).length;
        if (bytes > 5 * 1024 * 1024)
          throw Error("Fixture exceeds import limit");
        const formats: Format[] = header.map((_, i) => ({
          type: i === 0 ? "category" : "number",
          decimal: ".",
          thousands: "",
          dateFormat: "ISO",
        }));
        let start = performance.now();
        const dataset: Dataset = convertTable(
          parseCSV(csv),
          formats,
          `Benchmark ${size} ${worst} ${repeat}`,
          true,
        ).dataset;
        const importMs = performance.now() - start;
        if (dataset.rows.length !== size) throw Error("Lost rows");
        start = performance.now();
        profile(dataset);
        const profileMs = performance.now() - start;
        const widgets: Widget[] = Array.from({ length: 10 }, (_, i) => ({
          id: "w_" + i,
          kind: i % 2 ? "kpi" : "chart",
          title: "Measure " + i,
          width: "half",
          ...(i % 2
            ? { aggregation: { op: "sum", columnId: "c_2" } }
            : {
                chart: {
                  type: "histogram",
                  x: "c_2",
                  title: "Distribution",
                  bins: 20,
                },
              }),
        }));
        const worker = new JobClient(
          () =>
            new Worker(
              new URL("../frontend/dataset.worker.ts", import.meta.url),
              { type: "module" },
            ),
          dataset,
          "bench",
        );
        start = performance.now();
        await worker.run({ type: "query", query: { filters: [], widgets } });
        const initMs = performance.now() - start;
        start = performance.now();
        const filtered: any = await worker.run({
          type: "query",
          query: {
            filters: [{ columnId: "c_2", op: "range", min: -250, max: 250 }],
            widgets,
          },
        });
        const filterMs = performance.now() - start;
        const expected = dataset.rows.filter(
          (r) => typeof r.c_2 === "number" && r.c_2 >= -250 && r.c_2 <= 250,
        ).length;
        if (filtered.indices.length !== expected)
          throw Error("Wrong filtered count");
        worker.dispose();
        start = performance.now();
        const saved: any = await api("datasets", "POST", dataset);
        const saveMs = performance.now() - start;
        start = performance.now();
        const loaded: any = await api("datasets/" + saved.id);
        const reloadMs = performance.now() - start;
        if (loaded.data.rows.length !== size)
          throw Error("Lost persisted rows");
        const config = {
          configVersion: 1,
          datasetId: saved.id,
          datasetRevision: 1,
          title: dataset.title,
          filters: [],
          widgets,
        };
        start = performance.now();
        const dash: any = await api("dashboards", "POST", config);
        await api("dashboards/" + dash.id);
        const dashboardRoundtripMs = performance.now() - start;
        await api("dashboards/" + dash.id, "DELETE", { revision: 1 });
        await api("datasets/" + saved.id, "DELETE", { revision: 1 });
        runs.push({
          size,
          worst,
          repeat,
          bytes,
          columns: 30,
          widgets: 10,
          importMs,
          profileMs,
          initMs,
          filterMs,
          saveMs,
          reloadMs,
          dashboardRoundtripMs,
          heapBytes: (performance as any).memory?.usedJSHeapSize ?? null,
        });
        console.log(
          `Benchmark sample ${runs.length}/30: ${size} rows, worst=${worst}, import=${importMs.toFixed(1)}ms, filter=${filterMs.toFixed(1)}ms`,
        );
      }
  return {
    userAgent: navigator.userAgent,
    hardwareConcurrency: navigator.hardwareConcurrency,
    deviceMemory: (navigator as any).deviceMemory ?? null,
    runs,
  };
}
