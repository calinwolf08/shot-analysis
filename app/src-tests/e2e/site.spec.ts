/**
 * The public site (docs/public-site.md): /welcome opens without an account,
 * a signed-out visitor at / is sent there, and its buttons reach the app.
 */
import { expect, test } from "./fixtures";
import { onboard } from "./helpers";

test("the landing page renders signed out, with its screenshots", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(String(err)));

  await page.goto("/welcome");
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

test("a signed-out visitor at / lands on the public site", async ({ page }) => {
  await page.goto("/?e2e=replay");
  await page.waitForURL("**/welcome?e2e=replay");
  await expect(page.getByTestId("site-headline")).toBeVisible();
});

test("Get started opens sign-up, Sign in opens sign-in", async ({ page }) => {
  await page.goto("/welcome");
  await page.getByTestId("site-get-started").click();
  await page.waitForURL("**/auth/sign-up");
  await expect(page.getByTestId("auth-email")).toBeVisible();

  await page.goto("/welcome");
  await page.getByTestId("site-sign-in").click();
  await page.waitForURL("**/auth/sign-in");
  await expect(page.getByTestId("auth-sign-in")).toBeVisible();
});

test("a signed-in player can still open the public site", async ({ page }) => {
  await onboard(page, "?e2e=replay", "Visitor");
  await page.goto("/welcome");
  await expect(page.getByTestId("site-headline")).toBeVisible();
  // And / still goes to the app.
  await page.goto("/?e2e=replay");
  await page.waitForURL("**/practice?e2e=replay");
});
