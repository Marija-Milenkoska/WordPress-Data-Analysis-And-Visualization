import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import Papa from "papaparse";
const password = "datascope-local-test-only";
async function login(page: Page, user = "admin") {
  await page.goto("/wp-login.php");
  await expect(page.getByLabel("Username or Email Address")).toBeFocused();
  await page.getByLabel("Username or Email Address").fill(user);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Log In", exact: true }).click();
  await page.waitForURL("**/wp-admin/**");
}
async function admin(page: Page) {
  await page.goto("/wp-admin/admin.php?page=datascope");
  await expect(
    page.getByRole("button", { name: "Внеси CSV", exact: true }),
  ).toBeVisible();
}
async function nonce(page: Page) {
  return page.evaluate(() => window.DataScopeWP!.nonce);
}
const samples = [
  { name: "sales", total: 2100, category: "Категорија" },
  { name: "companies", total: 180, category: "Компанија" },
  { name: "tourism", total: 810, category: "Регион" },
];
for (const sample of samples)
  test(`${sample.name}: import → prepare → chart → save → reload → shortcode → CSV/PNG`, async ({
    page,
    playwright,
  }, info) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await login(page);
    await admin(page);
    await page.getByRole("button", { name: "Внеси CSV", exact: true }).click();
    await page
      .locator("input[type=file]")
      .setInputFiles(resolve(`fixtures/demo/${sample.name}.csv`));
    await page
      .getByRole("button", { name: "Провери конверзија", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Потврди типови и продолжи", exact: true })
      .click();
    await expect(
      page.getByText("6 редици · 3 колони", { exact: false }).first(),
    )
      .toBeVisible()
      .catch(async () => {
        await expect(
          page.getByText("6 редици · 4 колони", { exact: false }).first(),
        ).toBeVisible();
      });
    // Explicit preparation preview/confirmation, keeping the independently known sum.
    await page
      .getByRole("combobox", { name: "Вид", exact: true })
      .selectOption("deduplicate");
    await page
      .getByRole("button", { name: "Прегледај промена", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Потврди промена", exact: true })
      .click();
    await page
      .getByRole("button", {
        name: "Зачувај dataset во WordPress",
        exact: true,
      })
      .click();
    await page
      .getByRole("button", { name: "Создај dashboard", exact: true })
      .click();
    const title = `E2E ${info.project.name} ${sample.name}`;
    await page
      .getByRole("textbox", { name: "Наслов на dashboard", exact: true })
      .fill(title);
    await page
      .getByRole("button", { name: "Додај widget", exact: true })
      .click();
    await page
      .getByRole("combobox", { name: "Вид widget", exact: true })
      .selectOption("chart");
    await page
      .getByRole("combobox", { name: "X колона", exact: true })
      .selectOption({
        label:
          sample.category +
          (sample.name === "sales" ? " (category)" : " (category)"),
      });
    await page
      .getByRole("combobox", { name: "Агрегација", exact: true })
      .selectOption("sum");
    await page
      .getByRole("combobox", { name: "Мерка за агрегација", exact: true })
      .selectOption("c_3");
    await page
      .getByRole("textbox", { name: "Наслов на график", exact: true })
      .fill("Проверена сума");
    await page
      .getByRole("button", { name: "Прегледај widget", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Примени widget", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Додај widget", exact: true })
      .click();
    await page
      .getByRole("combobox", { name: "Вид widget", exact: true })
      .selectOption("kpi");
    await page
      .getByRole("combobox", { name: "Агрегација", exact: true })
      .selectOption("sum");
    await page
      .getByRole("combobox", { name: "Мерка за агрегација", exact: true })
      .selectOption("c_3");
    await page
      .getByRole("button", { name: "Прегледај widget", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Примени widget", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Зачувај dashboard", exact: true })
      .click();
    const code = page
      .locator("code")
      .filter({ hasText: "[datascope_dashboard" });
    await expect(code).toBeVisible();
    const shortcode = (await code.innerText()).trim();
    await page.reload();
    await page.getByRole("button", { name: "Контролни табли", exact: true }).click();
    await page
      .getByRole("article")
      .filter({ hasText: title })
      .getByRole("button", { name: "Отвори", exact: true })
      .click();
    await expect(
      page.getByRole("textbox", { name: "Наслов на dashboard", exact: true }),
    ).toHaveValue(title);
    const response = await page.request.post("/wp-json/wp/v2/pages", {
      headers: { "X-WP-Nonce": await nonce(page) },
      data: { title, content: `${shortcode}\n${shortcode}`, status: "publish" },
    });
    expect(response.status()).toBe(201);
    const post = await response.json();
    await page.goto(post.link);
    await expect(page.locator(".datascope-viewer")).toHaveCount(2);
    await expect(
      page.locator(".datascope-viewer").first().getByRole("status").first(),
    ).toContainText("6 / 6");
    const viewer = page.locator(".datascope-viewer").first();
    await expect(viewer.locator(".ds-kpis strong")).toHaveText(
      await page.evaluate(
        (total) => new Intl.NumberFormat("mk").format(total),
        sample.total,
      ),
    );
    const csvWait = page.waitForEvent("download");
    await viewer
      .getByRole("button", {
        name: "Извези филтрирани податоци (CSV)",
        exact: true,
      })
      .click();
    const csv = await csvWait;
    const parsed = Papa.parse(await readFile((await csv.path())!, "utf8"), {
      header: true,
      skipEmptyLines: true,
    });
    expect(parsed.data).toHaveLength(6);
    expect(
      parsed.data.reduce(
        (s: number, r: any) => s + Number(Object.values(r)[2]),
        0,
      ),
    ).toBe(sample.total);
    const pngWait = page.waitForEvent("download");
    await viewer
      .getByRole("button", { name: "Извези график (PNG)", exact: true })
      .click();
    const png = await readFile((await (await pngWait).path())!);
    expect(png.readUInt32BE(16)).toBe(1600);
    expect(png.readUInt32BE(20)).toBe(1000);
    expect(png.length).toBeGreaterThan(5000);
    await viewer
      .getByRole("combobox", { name: "Колона за global филтер", exact: true })
      .selectOption("c_3");
    await viewer
      .getByRole("combobox", { name: "Global услов", exact: true })
      .selectOption("is-missing");
    await viewer
      .getByRole("button", { name: "Додај global филтер", exact: true })
      .click();
    await expect(viewer.getByRole("status").first()).toContainText("0 / 6");
    await expect(
      page.locator(".datascope-viewer").nth(1).getByRole("status").first(),
    ).toContainText("6 / 6");
    await viewer
      .getByRole("button", { name: "Врати зачувани филтри", exact: true })
      .click();
    await expect(viewer.getByRole("status").first()).toContainText("6 / 6");
    await page.setViewportSize({ width: 360, height: 800 });
    // ResizeObserver/Chart.js settle after the viewport change, not synchronously.
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(360);
    await page.screenshot({
      path: `test-results/${info.project.name}-${sample.name}-mobile.png`,
      fullPage: true,
    });
    expect(errors).toEqual([]);
    // Anonymous HTTP context must not receive mount, config, rows or private title.
    const anonymous = await playwright.request.newContext();
    const privatePage = await anonymous.get(post.link);
    const html = await privatePage.text();
    expect(html).not.toContain("data-dashboard-id=");
    expect(html).toContain("wp-login.php");
    expect(privatePage.headers()["cache-control"]).toContain("no-store");
    await anonymous.dispose();
  });
test("invalid CSV, failed API and anonymous access", async ({
  page,
  playwright,
}) => {
  await login(page);
  await admin(page);
  await page.getByRole("button", { name: "Внеси CSV", exact: true }).click();
  await page.locator("input[type=file]").setInputFiles({
    name: "broken.csv",
    mimeType: "text/csv",
    buffer: Buffer.from('a,b\n"unterminated'),
  });
  await expect(page.getByRole("alert")).toBeVisible();
  await page.route("**/wp-json/datascope/v1/datasets?**", (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ message: "Controlled test failure" }),
    }),
  );
  await page
    .getByRole("button", { name: "Зачувани податоци", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText(
    "Controlled test failure",
  );
  await page.unrouteAll();
  const anonymous = await playwright.request.newContext();
  const api = await anonymous.get(
    "http://127.0.0.1:9403/wp-json/datascope/v1/datasets",
  );
  expect(api.status()).toBe(401);
  expect(api.headers()["cache-control"]).toContain("no-store");
  await anonymous.dispose();
});
