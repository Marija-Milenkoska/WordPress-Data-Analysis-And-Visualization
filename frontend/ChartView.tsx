import { t, format } from "./i18n";
import React, { useEffect, useRef, useState } from "react";
import { Chart, registerables, type ChartConfiguration } from "chart.js";
import type { ChartConfig, Dataset, Cell } from "./contracts";
import type { ChartResult } from "./chart-engine";
import { display } from "./data-engine";
import { chartCsv, downloadCsv, downloadBlob, filename } from "./export";
Chart.register(...registerables);
const palette = [
  "#24756a",
  "#386bb0",
  "#a74755",
  "#9063b0",
  "#a56a1f",
  "#328394",
  "#657b32",
  "#bd6040",
];
export function seriesColor(key: string) {
  let n = 0;
  for (const c of key) n = (n * 31 + c.charCodeAt(0)) >>> 0;
  return palette[n % palette.length];
}
const label = (v: Cell) => (v === null ? t("(Недостига)") : String(v));
const wrapLabel = (s: string) => s.match(/.{1,40}(?:\s|$)|.{1,40}/gu) ?? [s];
export default function ChartView({
  config,
  result,
  dataset,
}: {
  config: ChartConfig;
  result: ChartResult;
  dataset: Dataset;
}) {
  const canvas = useRef<HTMLCanvasElement | null>(null),
    [page, setPage] = useState(1),
    [error, setError] = useState("");
  const instance = useRef<Chart | null>(null);
  const [exporting, setExporting] = useState(false),
    [exportStatus, setExportStatus] = useState("");
  async function exportPng() {
    if (!instance.current) return;
    setExporting(true);
    setExportStatus("");
    const surface = document.createElement("canvas");
    surface.width = 1600;
    surface.height = 1000;
    let exported: Chart | undefined;
    try {
      const original = instance.current.config as ChartConfiguration;
      const wrap = (value: string) =>
        value.match(/.{1,60}(?:\s|$)|.{1,60}/gu) ?? [value];
      exported = new Chart(surface, {
        type: original.type,
        data: structuredClone(original.data),
        options: {
          ...original.options,
          responsive: false,
          animation: false,
          devicePixelRatio: 1,
          maintainAspectRatio: false,
          plugins: {
            ...original.options?.plugins,
            title: {
              display: true,
              text: wrap(config.title),
            },
            subtitle: {
              display: result.reduced,
              text: format("Приказ: %1$s/%2$s", result.display.length, result.points.length),
            },
          },
        },
        plugins: [
          {
            id: "export-background",
            beforeDraw(chart) {
              const ctx = chart.ctx;
              ctx.save();
              ctx.globalCompositeOperation = "destination-over";
              ctx.fillStyle = "white";
              ctx.fillRect(0, 0, chart.width, chart.height);
              ctx.restore();
            },
          },
        ],
      } as ChartConfiguration);
      exported.update("none");
      const blob = await new Promise<Blob>((resolve, reject) =>
        surface.toBlob(
          (b) =>
            b ? resolve(b) : reject(Error(t("PNG не можеше да се создаде."))),
          "image/png",
        ),
      );
      downloadBlob(blob, filename(config.title, "png"));
      setExportStatus(t("PNG е подготвен (1600 × 1000)."));
    } catch (e) {
      setExportStatus((e as Error).message);
    } finally {
      exported?.destroy();
      setExporting(false);
    }
  }
  useEffect(() => setPage(1), [result]);
  useEffect(() => {
    if (!canvas.current || !result.display.length) return;
    let chart: Chart | undefined;
    setError("");
    try {
      const series = [...new Set(result.display.map((p) => p.series))];
      const xs = [
        ...new Set(result.display.map((p) => JSON.stringify(p.x))),
      ].map((x) => JSON.parse(x) as Cell);
      const numericLine =
        config.type === "line" &&
        dataset.columns.find((c) => c.id === config.x)?.type === "number";
      const data = series.map((key) => {
        const points = result.display.filter((p) => p.series === key);
        const indexed = new Map(points.map((p) => [JSON.stringify(p.x), p.y]));
        return {
          label: key,
          borderColor: seriesColor(key),
          backgroundColor: seriesColor(key),
          borderWidth: 2,
          pointRadius: config.type === "scatter" ? 3 : 2,
          spanGaps: false,
          data:
            config.type === "scatter" || numericLine
              ? points.map((p) => ({
                  x: p.x as number,
                  y: p.y,
                }))
              : xs.map((x) => indexed.get(JSON.stringify(x)) ?? null),
        };
      });
      const chartConfig = {
        type: config.type === "histogram" ? "bar" : config.type,
        data: {
          labels: xs.map(label),
          datasets: data,
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          plugins: {
            legend: {
              display: series.length > 1,
              labels: { generateLabels(chart: Chart) {
                return Chart.defaults.plugins.legend.labels.generateLabels(chart).map(item => ({...item, text: item.text.length > 40 ? item.text.slice(0,37) + "…" : item.text}));
              } },
            },
            title: {
              display: true,
              text: wrapLabel(config.title),
            },
            tooltip: {
              callbacks: {
                label: (ctx: any) =>
                  `${ctx.dataset.label}: ${display(ctx.parsed.y)} ${config.unit ?? ""}`,
              },
            },
          },
          scales: {
            x: {
              type:
                config.type === "scatter" || numericLine
                  ? "linear"
                  : "category",
              title: {
                display: true,
                text:
                  wrapLabel(dataset.columns.find((c) => c.id === config.x)?.name ?? ""),
              },
              ticks: {
                maxRotation: 45,
                autoSkip: true,
                callback: function (this: any, value: any) {
                  const s = String(this.getLabelForValue(value));
                  return s.length > 28 ? s.slice(0, 25) + "…" : s;
                },
              },
            },
            y: {
              beginAtZero: ["bar", "histogram"].includes(config.type),
              title: {
                display: true,
                text:
                  wrapLabel(config.unit ||
                  dataset.columns.find(
                    (c) => c.id === (config.y ?? config.aggregation?.columnId),
                  )?.name ||
                  t("Број")),
              },
            },
          },
        },
      };
      chart = new Chart(canvas.current, chartConfig as ChartConfiguration);
      instance.current = chart;
    } catch (e) {
      setError((e as Error).message);
    }
    return () => {
      chart?.destroy();
      instance.current = null;
    };
  }, [config, result, dataset]);
  return (
    <div className="ds-chart">
      <div className="actions">
        <button
          onClick={() =>
            downloadCsv(chartCsv(result), config.title + "-results")
          }
        >
          {t("Извези резултати (CSV)")}
        </button>
        <button
          disabled={exporting || !result.display.length || !!error}
          onClick={() => void exportPng()}
        >
          {t("Извези график (PNG)")}
        </button>
      </div>
      <p role="status">{exportStatus}</p>
      <p>{result.note}</p>
      <p>
        {result.inputRows} {t("филтрирани редици · исклучени X/Y:")}{" "}
        {result.excluded} {t("· null мерки:")} {result.missingMeasures}{" "}
        {t("· категории над Top N:")} {result.omittedGroups}
        {config.other ? t(" (вклучени во Other)") : ""}
      </p>
      {result.reduced && (
        <p className="ds-warning">
          {t("Означено display reduction:")} {result.display.length} {t("од")}{" "}
          {result.points.length}{" "}
          {t("точки. Табелата и статистиките ги користат сите резултати.")}
        </p>
      )}
      {!result.points.length ? (
        <p>{t("Нема податоци за графикот.")}</p>
      ) : (
        <div className="ds-canvas">
          <canvas
            ref={canvas}
            role="img"
            aria-label={
              config.title + t(" — детални вредности во табелата подолу")
            }
          />
        </div>
      )}
      {error && (
        <p role="alert">
          {t("Графикот не се вчита:")} {error}{" "}
          {t(". Вредностите се во табелата.")}
        </p>
      )}
      <details>
        <summary>
          {t("Табела на резултати (")} {result.points.length})
        </summary>
        <div className="table-scroll" tabIndex={0} role="region" aria-label={t("Табела со хоризонтално скролање")}>
          <table>
            <thead>
              <tr>
                <th>{t("X / интервал")}</th>
                <th>{t("Серија")}</th>
                <th>{t("Вредност")}</th>
                <th>{t("Валидни n")}</th>
                <th>{t("Редици")}</th>
              </tr>
            </thead>
            <tbody>
              {result.points.slice((page - 1) * 20, page * 20).map((p, i) => (
                <tr key={i}>
                  <th>{label(p.x)}</th>
                  <td>{p.series}</td>
                  <td>{display(p.y)}</td>
                  <td>{p.n}</td>
                  <td>{p.rows}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="actions">
          <button
            aria-label={t("Претходна страница од резултатите")}
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
          >
            ←
          </button>
          <span>
            {page} / {Math.max(1, Math.ceil(result.points.length / 20))}
          </span>
          <button
            aria-label={t("Следна страница од резултатите")}
            disabled={page * 20 >= result.points.length}
            onClick={() => setPage((p) => p + 1)}
          >
            →
          </button>
        </div>
      </details>
    </div>
  );
}
