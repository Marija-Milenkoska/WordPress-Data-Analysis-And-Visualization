import { test, expect, type Page } from "@playwright/test";
async function login(page: Page, user = "admin") {
  await page.goto("/wp-login.php");
  await expect(page.getByLabel("Username or Email Address")).toBeFocused();
  await page.getByLabel("Username or Email Address").fill(user);
  await page
    .getByLabel("Password", { exact: true })
    .fill("datascope-local-test-only");
  await page.getByRole("button", { name: "Log In", exact: true }).click();
  await page.waitForURL("**/wp-admin/**");
}
async function workbench(page: Page) {
  await page.goto("/wp-admin/admin.php?page=datascope");
  await expect(
    page.getByRole("button", { name: "Внеси CSV", exact: true }),
  ).toBeVisible();
}
test("HTTP authorization, expired session, hostile text and two-tab revision conflict", async ({
  page,
  browser,
}) => {
  await login(page);
  await workbench(page);
  const nonce = await page.evaluate(() => window.DataScopeWP!.nonce);
  const title = '<img src=x onerror="window.__xss=1">';
  const dataset = {
    schemaVersion: 1,
    title,
    columns: [
      {
        id: "c_1",
        name: "<script>window.__xss=1</script>",
        type: "number",
        nullable: true,
      },
    ],
    rows: [{ c_1: 1 }],
  };
  const saved = await (
    await page.request.post("/wp-json/datascope/v1/datasets", {
      headers: { "X-WP-Nonce": nonce },
      data: dataset,
    })
  ).json();
  const config = {
    configVersion: 1,
    datasetId: saved.id,
    datasetRevision: 1,
    title,
    filters: [],
    widgets: [{ id: "w_1", kind: "table", title }],
  };
  const dashboard = await (
    await page.request.post("/wp-json/datascope/v1/dashboards", {
      headers: { "X-WP-Nonce": nonce },
      data: config,
    })
  ).json();
  const created = await (
    await page.request.post("/wp-json/wp/v2/pages", {
      headers: { "X-WP-Nonce": nonce },
      data: {
        title: "Security fixture",
        status: "publish",
        content: `[datascope_dashboard id="${dashboard.id}"]`,
      },
    })
  ).json();
  await page.goto(created.link);
  await expect(page.locator(".datascope-viewer h2")).toHaveText(title);
  await expect(
    page.locator(".datascope-viewer img,.datascope-viewer script"),
  ).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__xss)).toBeUndefined();
  const deniedContext = await browser.newContext();
  const denied = await deniedContext.newPage();
  await login(denied, "denied");
  await denied.goto(created.link);
  await expect(denied.locator(".datascope-access")).toContainText(
    "Потребна е дозвола",
  );
  await expect(denied.locator(".datascope-viewer")).toHaveCount(0);
  await deniedContext.close();
  await workbench(page);
  const other = await page.context().newPage();
  await workbench(other);
  for (const tab of [page, other]) {
    await tab.getByRole("button", { name: "Контролни табли", exact: true }).click();
    await tab
      .getByRole("article")
      .filter({ hasText: title })
      .getByRole("button", { name: "Отвори", exact: true })
      .click();
    await expect(
      tab.getByRole("textbox", { name: "Наслов на dashboard", exact: true }),
    ).toHaveValue(title);
  }
  await page
    .getByRole("textbox", { name: "Наслов на dashboard", exact: true })
    .fill("Updated by first tab");
  await page
    .getByRole("button", { name: "Зачувај dashboard", exact: true })
    .click();
  await expect(
    page.getByText("Зачувано приватно.", { exact: false }).last(),
  ).toBeVisible();
  await other
    .getByRole("textbox", { name: "Наслов на dashboard", exact: true })
    .fill("Stale second tab");
  await other
    .getByRole("button", { name: "Зачувај dashboard", exact: true })
    .click();
  await expect(other.getByRole("alert").last()).toContainText("променет");
  await other.close();
  await page.context().clearCookies();
  await page.goto(created.link);
  await expect(page.locator(".datascope-access")).toContainText(
    "потребна е најава",
  );
  await expect(page.locator(".datascope-viewer")).toHaveCount(0);
});
test("installed ZIP renders in a second bundled WordPress theme", async ({
  page,
}, info) => {
  test.skip(
    info.project.name !== "chromium",
    "Shared theme switch is checked once.",
  );
  await login(page);
  await page.goto("/wp-admin/themes.php");
  const theme = page
    .locator(".theme")
    .filter({ hasText: "Twenty Twenty-Four" });
  await expect(theme).toBeVisible();
  await theme
    .getByRole("link", { name: "Activate Twenty Twenty-Four", exact: true })
    .click();
  await expect(page.locator(".theme.active")).toContainText(
    "Twenty Twenty-Four",
  );
  await workbench(page);
  const nonce = await page.evaluate(() => window.DataScopeWP!.nonce);
  const saved = await (
    await page.request.post("/wp-json/datascope/v1/datasets", {
      headers: { "X-WP-Nonce": nonce },
      data: {
        schemaVersion: 1,
        title: "Theme fixture",
        columns: [{ id: "c_1", name: "Value", type: "number", nullable: true }],
        rows: [{ c_1: 42 }],
      },
    })
  ).json();
  expect(saved.id).toBeGreaterThan(0);
  const dashboard = await (
    await page.request.post("/wp-json/datascope/v1/dashboards", {
      headers: { "X-WP-Nonce": nonce },
      data: {
        configVersion: 1,
        datasetId: saved.id,
        datasetRevision: 1,
        title: "Theme compatibility",
        filters: [],
        widgets: [{ id: "w_1", kind: "table", title: "Verified rows" }],
      },
    })
  ).json();
  expect(dashboard.id).toBeGreaterThan(0);
  const post = await (
    await page.request.post("/wp-json/wp/v2/pages", {
      headers: { "X-WP-Nonce": nonce },
      data: {
        title: "Second theme",
        status: "publish",
        content: `[datascope_dashboard id="${dashboard.id}"]`,
      },
    })
  ).json();
  await page.goto(post.link);
  await expect(page.locator(".datascope-viewer h2")).toBeVisible();
  await expect(page.locator(".datascope-viewer tbody")).toContainText("42");
  await page.screenshot({
    path: "test-results/second-theme.png",
    fullPage: true,
  });
  await page.goto("/wp-admin/themes.php");
  await page
    .locator(".theme")
    .filter({ hasText: "Twenty Twenty-Five" })
    .getByRole("link", { name: "Activate Twenty Twenty-Five", exact: true })
    .click();
});
