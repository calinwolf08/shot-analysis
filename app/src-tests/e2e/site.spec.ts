/**
 * The public site (docs/public-site.md): the landing page is the home page
 * `/`, open without an account; players with a session skip to the app.
 */
import { expect, test } from "./fixtures";
import { onboard } from "./helpers";

test("the landing page renders signed out, with its screenshots", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(String(err)));

  await page.goto("/");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId("site-headline")).toHaveText(
    "A shooting coach in your pocket.",
  );
  // The app doesn't boot on the public site.
  await expect(page.getByTestId("db-ready")).toHaveCount(0);

  // Every screenshot loads.
  const imgs = page.locator(".phone-shot img");
  await expect(imgs).toHaveCount(4);
  for (const img of await imgs.all()) {
    await img.scrollIntoViewIfNeeded();
    await expect
      .poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth))
      .toBeGreaterThan(0);
  }
  expect(errors).toEqual([]);
});

test("the landing page is real HTML before any script runs", async ({
  browser,
}) => {
  const ctx = await browser.newContext({ javaScriptEnabled: false });
  const page = await ctx.newPage();
  await page.goto("/");
  await expect(page.getByTestId("site-headline")).toBeVisible();
  await ctx.close();
});

test("Get started opens sign-up, Sign in opens sign-in", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("site-get-started").click();
  await page.waitForURL("**/auth/sign-up");
  await expect(page.getByTestId("auth-email")).toBeVisible();

  await page.goto("/");
  await page.getByTestId("site-sign-in").click();
  await page.waitForURL("**/auth/sign-in");
  await expect(page.getByTestId("auth-sign-in")).toBeVisible();
});

test("a signed-in player at / goes straight to the app", async ({ page }) => {
  await onboard(page, "?e2e=replay", "Visitor");
  await page.goto("/?e2e=replay");
  await page.waitForURL("**/practice?e2e=replay");
  await expect(page.getByTestId("site-headline")).toHaveCount(0);

  // Signing out from the app still goes to sign-in.
  await page.getByTestId("tab-profile").click();
  await page.getByTestId("account-sign-out").click();
  await page.waitForURL("**/auth/sign-in**");

  // Signed out again, / is the landing page.
  await page.goto("/");
  await expect(page.getByTestId("site-headline")).toBeVisible();
});
