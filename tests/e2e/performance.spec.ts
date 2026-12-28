import { test, expect } from "@playwright/test";
import { writeFile, mkdir } from "node:fs/promises";
import os from "node:os";
test("30 browser measurements: import, profile, worker, save/reload and memory", async ({
  page,
}, info) => {
  test.skip(
    info.project.name !== "chromium",
    "Resource benchmark uses Chromium memory instrumentation.",
  );
  // Thirty sequential samples include 180 real PHP/WASM REST requests.
  // This budget is separate from the asserted per-operation UX limits.
  test.setTimeout(1200000);
  page.on("console", (message) => {
    if (message.text().startsWith("Benchmark sample"))
      console.log(message.text());
  });
  await page.goto("/wp-login.php");
  await expect(page.getByLabel("Username or Email Address")).toBeFocused();
  await page.getByLabel("Username or Email Address").fill("admin");
  await page
    .getByLabel("Password", { exact: true })
    .fill("datascope-local-test-only");
  await page.getByRole("button", { name: "Log In", exact: true }).click();
  await page.waitForURL("**/wp-admin/**");
  await page.goto("/wp-admin/admin.php?page=datascope");
  await expect(
    page.getByRole("button", { name: "Внеси CSV", exact: true }),
  ).toBeVisible();
  const report = await page.evaluate(async () => {
    const url = "/wp-content/datascope-benchmark/benchmark.js";
    const { benchmark } = await import(/* @vite-ignore */ url);
    return benchmark();
  });
  const summary = [];
  for (const size of [100, 1000, 10000])
    for (const worst of [false, true]) {
      const rows = report.runs.filter(
        (r: any) => r.size === size && r.worst === worst,
      );
      const group: any = { size, worst };
      for (const key of [
        "importMs",
        "profileMs",
        "initMs",
        "filterMs",
        "saveMs",
        "reloadMs",
        "dashboardRoundtripMs",
        "heapBytes",
      ]) {
        const a = rows
          .map((r: any) => r[key])
          .sort((a: number, b: number) => a - b);
        group[key] = { median: a[2], max: a[4] };
      }
      summary.push(group);
    }
  await mkdir("test-results", { recursive: true });
  await writeFile(
    "test-results/performance.json",
    JSON.stringify(
      {
        ...report,
        cpu: os.cpus()[0].model,
        ramBytes: os.totalmem(),
        platform: os.platform(),
        summary,
      },
      null,
      2,
    ),
  );
  for (const row of report.runs) {
    expect(row.importMs).toBeLessThan(5000);
    expect(row.filterMs).toBeLessThan(1000);
  }
});
