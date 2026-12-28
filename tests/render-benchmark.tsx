import React from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { Chart } from "chart.js";
import WidgetView from "../frontend/WidgetView";
import { JobClient } from "../frontend/worker-client";
import type { Dataset, Widget } from "../frontend/contracts";
import type { QueryResult } from "../frontend/query-engine";

// Complements engine/REST timings with the actual ten-widget React/Chart.js view.
export async function renderBenchmark(sampleMemory: () => Promise<number>) {
  const samples = [];
  const host = document.createElement("section");
  host.className = "ds-dashboard";
  host.style.width = "1000px";
  document.body.append(host);
  const root = createRoot(host);
  const paint = () =>
    new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
  try {
    for (const size of [100, 1000, 10000])
      for (const worst of [false, true]) {
        const dataset: Dataset = {
          schemaVersion: 1,
          title: "Render benchmark",
          columns: Array.from({ length: 30 }, (_, c) => ({
            id: `c_${c + 1}`,
            name: `Column ${c + 1}`,
            type: c === 0 ? "category" : "number",
            nullable: true,
          })),
          rows: Array.from({ length: size }, (_, r) =>
            Object.fromEntries(
              Array.from({ length: 30 }, (_, c) => [
                `c_${c + 1}`,
                c === 0
                  ? worst
                    ? `unique-${r}-` + "Ж".repeat(45)
                    : `group-${r % 10}`
                  : worst && (r + c) % 7 === 0
                    ? null
                    : ((r * 17 * c) % 1000) - 500,
              ]),
            ),
          ),
        };
        const widgets: Widget[] = Array.from({ length: 10 }, (_, i) => ({
          id: `w_${i}`,
          title: `Measure ${i}`,
          width: "half",
          ...(i % 2
            ? {
                kind: "kpi" as const,
                aggregation: { op: "sum" as const, columnId: "c_2" },
              }
            : {
                kind: "chart" as const,
                chart: {
                  type: "histogram" as const,
                  x: "c_2",
                  title: "Distribution",
                  bins: 20,
                },
              }),
        }));
        const render = async (result: QueryResult) => {
          flushSync(() =>
            root.render(
              <div className="ds-widget-grid">
                {widgets.map((widget) => (
                  <article className="panel ds-widget ds-half" key={widget.id}>
                    <WidgetView
                      widget={widget}
                      dataset={dataset}
                      indices={result.indices}
                      result={result.widgets.find((w) => w.id === widget.id)}
                    />
                  </article>
                ))}
              </div>,
            ),
          );
          await paint();
          if (
            host.querySelectorAll(".ds-widget").length !== 10 ||
            host.querySelectorAll(".ds-kpis strong").length !== 5
          )
            throw Error("Incomplete widget render");
          const canvases = Array.from(host.querySelectorAll("canvas"));
          if (
            canvases.length !== 5 ||
            canvases.some(
              (canvas) => !Chart.getChart(canvas) || canvas.width <= 0,
            )
          )
            throw Error("Chart render missing");
          if (host.querySelector('[role="alert"]'))
            throw Error("Widget render error");
        };
        for (let repeat = 0; repeat < 5; repeat++) {
          const client = new JobClient(
            () =>
              new Worker(
                new URL("../frontend/dataset.worker.ts", import.meta.url),
                { type: "module" },
              ),
            dataset,
            `render-${size}-${worst}-${repeat}`,
          );
          try {
            await render(
              await client.run<QueryResult>({
                type: "query",
                query: { filters: [], widgets },
              }),
            );
            const started = performance.now();
            const filtered = await client.run<QueryResult>({
              type: "query",
              query: {
                filters: [
                  { columnId: "c_2", op: "range", min: -250, max: 250 },
                ],
                widgets,
              },
            });
            await render(filtered);
            const refreshMs = performance.now() - started;
            const expected = dataset.rows.filter(
              (r) => typeof r.c_2 === "number" && r.c_2 >= -250 && r.c_2 <= 250,
            );
            if (filtered.indices.length !== expected.length)
              throw Error("Render lost filtered rows");
            const sum = expected.reduce((total, r) => total + Number(r.c_2), 0);
            const formatted = new Intl.NumberFormat("mk", {
              maximumSignificantDigits: 10,
            }).format(sum);
            if (
              Array.from(host.querySelectorAll(".ds-kpis strong")).some(
                (node) => node.textContent !== formatted,
              )
            )
              throw Error("Rendered KPI differs from independent sum");
            samples.push({
              size,
              worst,
              repeat,
              refreshMs,
              widgets: 10,
              rows: filtered.indices.length,
              heapBytes: await sampleMemory(),
            });
          } finally {
            client.dispose();
          }
        }
      }
  } finally {
    root.unmount();
    host.remove();
  }
  return samples;
}
