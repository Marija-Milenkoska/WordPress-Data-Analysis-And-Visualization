import { test, expect } from "@playwright/test";
import { writeFile } from "node:fs/promises";

test("filter refresh paints ten real widgets within one second", async ({
  page,
}, info) => {
  test.skip(
    info.project.name !== "chromium",
    "Rendering benchmark is measured once on Chromium.",
  );
  test.setTimeout(180000);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");
  await page.exposeFunction("dataScopeHeapBytes", async () => {
    const { metrics } = await cdp.send("Performance.getMetrics");
    const used = metrics.find(
      (metric) => metric.name === "JSHeapUsedSize",
    )?.value;
    if (!used || !Number.isFinite(used))
      throw Error("Missing Chromium heap measurement");
    return used;
  });
  await page.goto("/wp-login.php");
  await expect(page.getByLabel("Username or Email Address")).toBeFocused();
  await page.getByLabel("Username or Email Address").fill("admin");
  await page
    .getByLabel("Password", { exact: true })
    .fill("datascope-local-test-only");
  await page.getByRole("button", { name: "Log In", exact: true }).click();
  await page.waitForURL("**/wp-admin/**");
  await page.addStyleTag({ path: "frontend/dashboard.css" });
  await page.addStyleTag({ path: "frontend/analysis.css" });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const samples = await page.evaluate(async () => {
    const url = "/wp-content/datascope-benchmark/benchmark.js";
    const { renderBenchmark } = await import(/* @vite-ignore */ url);
    return renderBenchmark(() => (window as any).dataScopeHeapBytes());
  });
  await writeFile(
    "test-results/render-performance.json",
    JSON.stringify(
      {
        measuredAt: new Date().toISOString(),
        browserVersion: page.context().browser()?.version(),
        memoryMethod:
          "CDP Performance.getMetrics JSHeapUsedSize, sampled after each render; main page heap, not process/worker peak RAM",
        samples,
      },
      null,
      2,
    ),
  );
  expect(samples).toHaveLength(30);
  expect(errors).toEqual([]);
  for (const sample of samples) expect(sample.refreshMs).toBeLessThan(1000);
});
