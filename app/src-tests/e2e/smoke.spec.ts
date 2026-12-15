import { expect, test } from "./fixtures";

test("app boots with no console errors (fresh profile → landing page → sign-in)", async ({
  page,
}) => {
  const consoleErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => consoleErrors.push(String(err)));

  await page.goto("/");

  // A fresh (signed-out) web visitor sees the public landing page…
  await expect(page.getByTestId("site-headline")).toBeVisible();

  // …and signs in from there; the app boots on the way.
  await page.getByTestId("site-sign-in").click();
  await page.waitForURL("**/auth/sign-in");
  await page.waitForSelector('[data-testid="db-ready"]', { state: "attached" });
  await expect(page.getByTestId("auth-sign-in")).toBeVisible();

  expect(consoleErrors).toEqual([]);
});
