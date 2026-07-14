import { expect, test } from "@playwright/test";

test("desktop preview fails closed without native bridge", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(message.text()); });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Profil local" })).toBeVisible();
  await expect(page.getByText("Bridge indisponible")).toBeVisible();
  await expect(page.getByText("Sans injection ni automatisation")).toBeVisible();
  await expect(page.getByText("Aucune partie ARAM synchronisee")).toBeVisible();
  const widths = await page.evaluate(() => ({ viewport: document.documentElement.clientWidth, document: document.documentElement.scrollWidth }));
  expect(widths.document).toBeLessThanOrEqual(widths.viewport);
  expect(consoleErrors).toEqual([]);
});

test("overlay preview remains compact and fails closed without native data", async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 590 });
  await page.goto("/?mode=overlay");

  await expect(page.getByText("EN ATTENTE", { exact: true })).toBeVisible();
  await expect(page.getByText("En attente d'une ARAM")).toBeVisible();

  const overflow = await page.evaluate(() => ({
    horizontal: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    vertical: document.documentElement.scrollHeight > document.documentElement.clientHeight,
  }));
  expect(overflow).toEqual({ horizontal: false, vertical: false });
});

test("explicit overlay preview is clearly labeled without fabricating a match", async ({ page }) => {
  await page.setViewportSize({ width: 440, height: 640 });
  await page.goto("/?mode=overlay&preview=1");

  await expect(page.getByText("MODE APERCU")).toBeVisible();
  await expect(page.getByText("Aucune partie synchronisee")).toBeVisible();
  await expect(page.getByText("LECTURE SEULE")).toBeVisible();
});
