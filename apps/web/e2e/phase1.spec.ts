import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("http://127.0.0.1:4100/health/ready", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ status: "ok", service: "lol-api", timestamp: "2026-07-13T00:00:00.000Z" }),
  }));
});

test("Draft Room preview keeps the board and decisions usable", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  await page.goto("/draft");

  await expect(page.getByText("Preview data only. Sign in to open a club draft.")).toBeVisible();
  await expect(page.getByText("Draft preview", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Recommended draft plans/ })).toBeVisible();
  await page.getByRole("button", { name: "Use plan" }).first().click();
  await expect(page.getByRole("button", { name: "Selected" })).toBeVisible();
  await page.getByRole("button", { name: "Update preview" }).click();

  await expect.poll(() => errors).toEqual([]);
  await expectNoHorizontalOverflow(page);
});

test("official Riot champion portraits load from the local catalog", async ({ page }) => {
  await page.goto("/champions");
  await expect(page.getByRole("heading", { name: "Champions" })).toBeVisible();
  const portraits = page.locator("img");
  await expect(portraits.first()).toBeVisible();
  expect(await portraits.count()).toBeGreaterThan(100);
  const broken = await portraits.evaluateAll((images) => images.filter((image) => {
    const element = image as HTMLImageElement;
    return element.complete && element.naturalWidth === 0;
  }).length);
  expect(broken).toBe(0);
  await expectNoHorizontalOverflow(page);
});

test("private routes fail closed without an identity provider", async ({ page }) => {
  await page.goto("/admin");
  await expect(page.getByText("Identity provider required")).toBeVisible({ timeout: 10_000 });
  await page.goto("/meta");
  await expect(page.getByText("Identity provider required")).toBeVisible({ timeout: 10_000 });
  await page.goto("/agents");
  await expect(page.getByText("Identity provider required")).toBeVisible({ timeout: 10_000 });
  await page.goto("/data");
  await expect(page.getByText("Identity provider required")).toBeVisible({ timeout: 10_000 });
  await page.goto("/live");
  await expect(page.getByText("Identity provider required")).toBeVisible({ timeout: 10_000 });
  await expectNoHorizontalOverflow(page);
});

async function expectNoHorizontalOverflow(page: import("@playwright/test").Page) {
  const widths = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth,
  }));
  expect(widths.document).toBeLessThanOrEqual(widths.viewport);
}
