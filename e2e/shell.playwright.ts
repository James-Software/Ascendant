import { expect, test } from "@playwright/test";

test("renders the entry page without horizontal overflow", async ({ page }, testInfo) => {
  const response = await page.goto("/");
  expect(response?.ok()).toBe(true);
  await expect(page.getByRole("main")).toBeVisible();
  expect(await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    content: document.documentElement.scrollWidth,
  }))).toEqual({ viewport: page.viewportSize()!.width, content: page.viewportSize()!.width });
  await page.screenshot({ path: testInfo.outputPath("entry-light.png"), scale: "css" });
});

test("honors system dark mode on the entry page", async ({ page }, testInfo) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  await expect(page.locator("html")).toHaveCSS("color-scheme", "dark");
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(20, 21, 25)");
  await page.screenshot({ path: testInfo.outputPath("entry-dark.png"), scale: "css" });
});

test.skip("bounded Dream and recurring schedule: awaiting Dreams routes", () => {});
test.skip("task receipt, memory, settings, and collective: awaiting their routes", () => {});
