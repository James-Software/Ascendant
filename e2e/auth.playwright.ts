import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { expect, test } from "@playwright/test";

const hasAuth = existsSync(new URL("../src/app/(auth)/sign-in/page.tsx", import.meta.url));
const hasChat = existsSync(new URL("../src/app/(app)/c/[id]/page.tsx", import.meta.url));

test.describe("local auth shell", () => {
  test.skip(!hasAuth, "Sign-in route is not present");

  test("shows visible keyboard focus and activates the sign-up link", async ({ page }) => {
    await page.goto("/sign-in");
    const email = page.getByLabel("Email");
    await page.keyboard.press("Tab");
    await expect(email).toBeFocused();
    await expect(email).toHaveCSS("outline-style", "solid");
    await page.keyboard.press("Tab");
    await expect(page.getByLabel("Password")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Sign in" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Create account" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/sign-up$/);
    await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
  });

  test("disables the sign-in button press transform under reduced motion", async ({ page }) => {
    await page.goto("/sign-in");
    const button = page.getByRole("button", { name: "Sign in" });
    await button.hover();
    await page.mouse.down();
    await expect.poll(() => button.evaluate((element) => element.matches(":active"))).toBe(true);
    await expect(button).not.toHaveCSS("transform", "none");
    await page.mouse.move(0, 0);
    await page.mouse.up();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await button.hover();
    await page.mouse.down();
    await expect.poll(() => button.evaluate((element) => element.matches(":active"))).toBe(true);
    await expect(button).toHaveCSS("transform", "none");
    await page.mouse.move(0, 0);
    await page.mouse.up();
  });
});

test("persists a synthetic fixture request and its declined approval across reloads", async ({ page }, testInfo) => {
  test.skip(!hasAuth || !hasChat, "Auth or conversation route is not present");
  test.skip(!process.env.ASCENDANT_E2E_DATABASE_URL, "No disposable local browser test database supplied");

  await page.goto("/sign-up");
  await expect(page.getByText("Dev mode · Local account only")).toBeVisible();
  await page.getByLabel("Name").fill("Synthetic Playwright user");
  await page.getByLabel("Email").fill(`browser-${randomUUID()}@ascendant.test`);
  await page.getByLabel("Password").fill("temporary-browser-fixture-only");
  await page.getByRole("button", { name: "Create account" }).click();

  const input = page.getByRole("textbox", { name: /^Message / });
  await expect(input).toBeVisible();
  await input.fill("Pay my Bayview Power bill (fixture)");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page).toHaveURL(/\/c\/[a-f0-9-]+$/);
  await page.reload();
  const approval = page.getByRole("region", { name: "Payment approval" });
  await expect(approval.getByText("Development fixture · No real money moves")).toBeVisible();
  await expect(approval.getByRole("button", { name: "Approve" })).toBeDisabled();
  await approval.getByRole("button", { name: "Not now" }).click();
  await expect(page.getByText("Payment canceled. Nothing was submitted.")).toBeVisible();
  await page.reload();
  await expect(page.locator("#thread-scroll").getByText("Pay my Bayview Power bill (fixture)", { exact: true })).toBeVisible();
  await expect(page.getByText("Payment canceled. Nothing was submitted.")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("fixture-chat-declined.png"), scale: "css" });
});
