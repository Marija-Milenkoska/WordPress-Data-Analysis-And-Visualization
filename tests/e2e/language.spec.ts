import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

async function changeLanguage(page: Page, language: string) {
  const form = page.locator("form.datascope-language").first();
  await form.locator("select").selectOption(language);
  await form.getByRole("button").click();
  await expect(
    page.locator("form.datascope-language select").first(),
  ).toHaveValue(language);
  await expect(
    page.locator("#datascope-root, .datascope-viewer").first(),
  ).toHaveAttribute("lang", language);
}

test("English and Macedonian persist per user without translating dataset content", async ({
  page,
  browser,
}, info) => {
  await page.goto("/wp-login.php");
  await page
    .getByLabel("Username or Email Address")
    .fill(`language_${info.project.name}`);
  await page
    .getByLabel("Password", { exact: true })
    .fill("datascope-local-test-only");
  await page.getByRole("button", { name: "Log In", exact: true }).click();
  await page.waitForURL("**/wp-admin/**");
  await page.goto("/wp-admin/admin.php?page=datascope");
  await expect(
    page.getByRole("button", { name: "Внеси CSV", exact: true }),
  ).toBeVisible();
  await changeLanguage(page, "en");
  await expect(
    page.getByRole("button", { name: "Import CSV", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Plugin data settings", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(page.locator("form.datascope-language select")).toHaveValue(
    "en",
  );
  const nonce = () => page.evaluate(() => window.DataScopeWP!.nonce);
  const settingsNonce = await page
    .locator('form.datascope-language input[name="_wpnonce"]')
    .inputValue();
  const invalid = await page.request.post("/wp-admin/admin-post.php", {
    form: {
      action: "datascope_language",
      _wpnonce: settingsNonce,
      language: "../../invalid",
    },
  });
  expect(invalid.status()).toBe(400);
  expect(await invalid.text()).toContain("Unsupported interface language.");
  const forged = await page.request.post("/wp-admin/admin-post.php", {
    form: { action: "datascope_language", _wpnonce: "invalid", language: "mk" },
  });
  expect(forged.status()).toBe(403);
  await page.getByRole("button", { name: "Import CSV", exact: true }).click();
  await page
    .locator('input[type="file"]')
    .setInputFiles({
      name: "invalid.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("Категорија,Revenue\nBooks,10,extra"),
    });
  await expect(page.getByRole("alert").first()).toContainText(
    "Record 2: expected 2 fields, received 3",
  );
  await page
    .locator('input[type="file"]')
    .setInputFiles({
      name: "Продажба Sales.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        "Категорија,Revenue\nКниги,100\nBooks,200\nВнеси CSV,300",
      ),
    });
  await page
    .getByRole("button", { name: "Check conversion", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Confirm types and continue", exact: true })
    .click();
  const savedResponse = page.waitForResponse(
    (r) =>
      r.url().includes("/datascope/v1/datasets") &&
      r.request().method() === "POST",
  );
  await page
    .getByRole("button", { name: "Save dataset in WordPress", exact: true })
    .click();
  const dataset = await (await savedResponse).json();
  expect(dataset.data.columns.map((c: { name: string }) => c.name)).toEqual([
    "Категорија",
    "Revenue",
  ]);
  expect(dataset.data.rows[2].c_1).toBe("Внеси CSV");
  await page
    .getByRole("button", { name: "Create dashboard", exact: true })
    .click();
  const title = "Мој dashboard / English title";
  await page
    .getByRole("textbox", { name: "Dashboard title", exact: true })
    .fill(title);
  await page.getByRole("button", { name: "Add widget", exact: true }).click();
  await page
    .getByRole("combobox", { name: "Widget type", exact: true })
    .selectOption("kpi");
  await page
    .getByRole("combobox", { name: "Aggregation", exact: true })
    .selectOption("sum");
  await page
    .getByRole("combobox", { name: "Aggregation measure", exact: true })
    .selectOption("c_2");
  await page
    .getByRole("button", { name: "Preview widget", exact: true })
    .click();
  await page.getByRole("button", { name: "Apply widget", exact: true }).click();
  await page
    .getByRole("button", { name: "Save dashboard", exact: true })
    .click();
  const code = page.locator("code").filter({ hasText: "[datascope_dashboard" });
  await expect(code).toBeVisible();
  const shortcode = await code.innerText();
  const response = await page.request.post("/wp-json/wp/v2/pages", {
    headers: { "X-WP-Nonce": await nonce() },
    data: {
      title: "Language verification",
      content: shortcode,
      status: "publish",
    },
  });
  expect(response.status()).toBe(201);
  await page.goto((await response.json()).link);
  await expect(page.locator(".datascope-viewer")).toHaveAttribute("lang", "en");
  await expect(
    page.getByRole("heading", { name: title, exact: true }),
  ).toBeVisible();
  await expect(page.locator(".ds-kpis strong")).toHaveText("600");
  await expect(
    page.getByRole("button", {
      name: "Export filtered data (CSV)",
      exact: true,
    }),
  ).toBeVisible();
  const downloadPromise = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Export filtered data (CSV)", exact: true })
    .click();
  const exported = await readFile(
    (await (await downloadPromise).path())!,
    "utf8",
  );
  expect(exported).toContain('"Категорија [c_1]"');
  expect(exported).toContain('"Внеси CSV"');
  await page.screenshot({
    path: `test-results/${info.project.name}-language-en.png`,
    fullPage: true,
  });
  await changeLanguage(page, "mk");
  await expect(
    page.getByRole("button", {
      name: "Извези филтрирани податоци (CSV)",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: title, exact: true }),
  ).toBeVisible();
  await expect(page.locator(".ds-kpis strong")).toHaveText("600");
  const reloaded = await page.request.get(
    `/wp-json/datascope/v1/datasets/${dataset.id}`,
    { headers: { "X-WP-Nonce": await nonce() } },
  );
  const unchanged = await reloaded.json();
  expect(unchanged.data).toEqual(dataset.data);
  expect(unchanged.revision).toBe(dataset.revision);
  await page.screenshot({
    path: `test-results/${info.project.name}-language-mk.png`,
    fullPage: true,
  });

  // A second account cannot inherit or change the first account's preference.
  await changeLanguage(page, "en");
  const otherContext = await browser.newContext();
  try {
    const other = await otherContext.newPage();
    await other.goto("http://127.0.0.1:9403/wp-login.php");
    await other.getByLabel("Username or Email Address").fill("admin");
    await other
      .getByLabel("Password", { exact: true })
      .fill("datascope-local-test-only");
    await other.getByRole("button", { name: "Log In", exact: true }).click();
    await other.waitForURL("**/wp-admin/**");
    await other.goto("http://127.0.0.1:9403/wp-admin/admin.php?page=datascope");
    await expect(other.locator("form.datascope-language select")).toHaveValue(
      "mk",
    );
    await expect(
      other.getByRole("button", { name: "Внеси CSV", exact: true }),
    ).toBeVisible();
  } finally {
    await otherContext.close();
  }
});
