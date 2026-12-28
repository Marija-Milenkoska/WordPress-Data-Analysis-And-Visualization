import { readFile, writeFile, mkdir, copyFile } from "node:fs/promises";
import { createHash } from "node:crypto";

const data = JSON.parse(
  await readFile("test-results/performance.json", "utf8"),
);
const render = JSON.parse(
  await readFile("test-results/render-performance.json", "utf8"),
);
const { version } = JSON.parse(await readFile("package.json", "utf8"));
if (data.runs.length !== 30 || render.samples.length !== 30)
  throw Error("Expected thirty engine and thirty rendering measurements");
const summary = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length !== 5 || sorted.some((v) => !Number.isFinite(v)))
    throw Error("Each scenario must have five finite measurements");
  return `${sorted[2].toFixed(1)} / ${sorted[4].toFixed(1)}`;
};
const timings = [],
  persistence = [],
  resources = [];
for (const size of [100, 1000, 10000])
  for (const worst of [false, true]) {
    const runs = data.runs.filter((r) => r.size === size && r.worst === worst);
    const painted = render.samples.filter(
      (r) => r.size === size && r.worst === worst,
    );
    const label = `${size} | ${worst ? "Долги текстови + sparse" : "Стандарден"}`;
    timings.push(
      `| ${label} | ${summary(runs.map((r) => r.importMs))} | ${summary(runs.map((r) => r.profileMs))} | ${summary(runs.map((r) => r.importMs + r.profileMs))} | ${summary(runs.map((r) => r.filterMs))} |`,
    );
    persistence.push(
      `| ${label} | ${summary(runs.map((r) => r.initMs))} | ${summary(runs.map((r) => r.saveMs))} | ${summary(runs.map((r) => r.reloadMs))} | ${summary(runs.map((r) => r.dashboardRoundtripMs))} |`,
    );
    resources.push(
      `| ${label} | ${summary(painted.map((r) => r.refreshMs))} | ${summary(painted.map((r) => r.heapBytes / 1048576))} |`,
    );
  }
if (
  data.runs.some(
    (r) => r.importMs + r.profileMs >= 5000 || r.filterMs >= 1000,
  ) ||
  render.samples.some((r) => r.refreshMs >= 1000)
)
  throw Error(
    "A performance target failed; document and resolve before reporting completion",
  );
const checksum = createHash("sha256")
  .update(await readFile(`dist/datascope-wp-${version}.zip`))
  .digest("hex");
const date = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Skopje",
}).format(new Date(render.measuredAt)).replaceAll("/", ".");
const destination = `docs/reports/${version}`;
await mkdir(destination, { recursive: true });
for (const name of ["performance", "render-performance"])
  await copyFile(`test-results/${name}.json`, `${destination}/${name}.json`);
await writeFile(
  "docs/performance.md",
  `# Перформанси — DataScope WP ${version}

Проверено на ${date}. Сите вредности во табелите се **медијана / максимум од 5 повторувања**. Временските вредности се во милисекунди.

Околина: ${data.cpu}; ${(data.ramBytes / 1073741824).toFixed(1)} GiB RAM; ${data.platform}; ${data.hardwareConcurrency} logical processors пријавени од browser. Rendering Chromium ${render.browserVersion}. Engine user agent: ${data.userAgent}.

WordPress 6.8.3 / PHP 8.3.36 / SQLite во Playground, локален loopback со еден PHP worker. ZIP ${version}: SHA-256 ${checksum}. PHP/WASM REST времињата не се предвидување за hosting/MySQL.

## Метод

Три големини × два вида податоци × пет повторувања = 30 мерења. Секој dataset има 30 колони и dashboard со 10 widgets (5 histogram и 5 KPI). Потешката варијанта има единствени категории, 45 кирилични знаци во секоја категорија и приближно 1/7 missing бројчени вредности. Примерите се синтетички.

tests/benchmark.ts го користи вистинскиот CSV parser, conversion/profile engine, module Worker и автентицирано WordPress REST API. Import не вклучува рачен file picker или времето што корисникот го троши за потврда на типови. Worker init вклучува старт, копирање dataset, валидација, профил и прва query. Filter е нова query по init, не кеширан повторен резултат. Се проверуваат бројот внесени/прочитани редици и независно очекуваниот filtered count.

tests/render-benchmark.tsx има дополнителни 30 мерења на query → React WidgetView → Chart.js → две animation frames. Се користат вистинските компоненти и dashboard CSS, ширина 1000 px, пет живи canvas графици и пет KPI. Вредностите се распределени со различен множител за и најмалите datasets да имаат непразен filtered subset. Сите KPI се споредуваат со независен збир. Ова ја мери обновата по промена на филтер; не вклучува рачно отворање select контрола или прво преземање assets.

## Внес и пресметки (ms)

| Редици | Сценарио | Import | Profile | Import + profile | Worker filter |
|---|---|---:|---:|---:|---:|
${timings.join("\n")}

## Worker и WordPress (ms)

| Редици | Сценарио | Worker init | Dataset save | Dataset reload | Dashboard save + reload |
|---|---|---:|---:|---:|---:|
${persistence.join("\n")}

## Исцртување и меморија

| Редици | Сценарио | Filter + 10 widgets (ms) | Sampled main-page JS heap (MiB) |
|---|---|---:|---:|
${resources.join("\n")}

Меморијата е CDP Performance.getMetrics / JSHeapUsedSize, земена по секое исцртување, без принуден garbage collection. Таа е heap на главната страница, **не вкупна process RAM, Worker heap или апсолутен peak**. Основниот performance.memory во engine извештајот е coarse/заокружен и не се користи за заклучок за меморијата. Ова не е повеќечасовен тест за memory leaks.

## Прифатени граници

Сите пет повторувања во сите сценарија се под 5 s за import + profile и под 1 s за filter + исцртување на 10 widgets. Лимитите остануваат 5 MiB CSV / 10.000 редици / 30 колони / 10 widgets; API payload 10 MiB. Default quota е 20 datasets и 50 MiB по корисник. Count/storage/payload одбивањето е проверено во WordPress integration suite; не се намалуваат или отфрлаат редици тивко. Benchmark test-сметката има повисока привремена quota, а default quota се проверува одделно.

Брзината важи за наведената околина и fixtures; не е гаранција за послаб уред, секој график/распределба, споделен hosting или сите browser верзии. Full CSV и статистиките користат целосен subset; визуелното reduction не ги менува.

Изворни мерења: [engine/REST](reports/${version}/performance.json), [render/memory](reports/${version}/render-performance.json). Повтори со npm run build:benchmark, npm run test:e2e, па node scripts/report-performance.mjs.
`,
);
console.log("Performance targets verified and docs/performance.md generated");

