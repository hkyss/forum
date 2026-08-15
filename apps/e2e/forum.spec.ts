import { expect, test } from "@playwright/test";

/**
 * The scenarios that have to work at all times. The data comes from the seed: if it has not
 * been run, these fail honestly on the first step rather than pretending to be green.
 *
 * They read the interface the way a person does — by visible words — so they are written
 * against the default locale, which is English (ADR 0007).
 */

const ADMIN = { email: "admin@example.com", password: "changeme" };

test.describe("a guest", () => {
  test("sees the open categories and not the closed one", async ({ page }) => {
    await page.goto("/");

    // The category is linked twice on this page — from the list and from the sidebar — so the
    // question is whether it is there at all, not which of the two the test happened to find.
    await expect(page.getByRole("link", { name: "Announcements" }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Staff room" })).toHaveCount(0);
  });

  test("reads a topic but is not offered a reply box", async ({ page }) => {
    await page.goto("/");
    await page
      .getByRole("link", { name: /The forum is open/ })
      .first()
      .click();

    await expect(page.getByRole("heading", { name: /The forum is open/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Publish" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Sign in" }).first()).toBeVisible();
  });

  test("reaches neither moderation nor the admin panel", async ({ page }) => {
    expect((await page.goto("/moderation"))?.status()).toBe(404);
    expect((await page.goto("/admin"))?.status()).toBe(404);
  });

  test("searches the forum and gets word forms with it", async ({ page }) => {
    await page.goto("/search?q=indexes");

    await expect(page.getByText(/Matches found/)).toBeVisible();
    await expect(page.getByRole("link", { name: /speed up the topic list/ }).first()).toBeVisible();
  });
});

test.describe("a member", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/sign-in");
    await page.getByLabel("Email").fill(ADMIN.email);
    await page.getByLabel("Password").fill(ADMIN.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL("/");
  });

  test("creates a topic and finds it in the category", async ({ page }) => {
    const title = `End-to-end check ${Date.now()}`;

    await page.goto("/new?category=offtopic");
    await page.getByLabel("Title").fill(title);
    await page.getByRole("textbox", { name: /Post/ }).fill("The body of a topic from an e2e test.");
    await page.getByRole("button", { name: "Publish" }).click();

    await expect(page.getByRole("heading", { name: title })).toBeVisible();

    await page.goto("/c/offtopic");
    await expect(page.getByRole("link", { name: title })).toBeVisible();
  });

  test("walks up from a subcategory to the section it sits in", async ({ page }) => {
    await page.goto("/c/offtopic");

    const trail = page.getByRole("navigation", { name: "Breadcrumb" });
    await trail.getByRole("link", { name: "General" }).click();

    await expect(page).toHaveURL("/c/general");
    await expect(page.getByRole("heading", { name: "General", level: 1 })).toBeVisible();
  });

  test("replies in a topic and the reply appears in the feed", async ({ page }) => {
    const body = `A reply from e2e ${Date.now()}`;

    // Reached by clicking rather than by address: a topic is addressed by its identifier, and
    // a test that hardcodes one breaks for a reason that has nothing to do with replying.
    await page.goto("/c/introductions");
    await page
      .getByRole("link", { name: /Hello everyone/ })
      .first()
      .click();

    await page.getByPlaceholder(/Write a reply/).fill(body);
    await page.getByRole("button", { name: "Publish" }).click();

    await expect(page.getByText(body)).toBeVisible();
  });

  test("quotes a post and the reply says whom it answers", async ({ page }) => {
    const body = `An answer from e2e ${Date.now()}`;

    await page.goto("/c/help");
    await page
      .getByRole("link", { name: /speed up the topic list/ })
      .first()
      .click();

    // The first post of the topic — the one the quote has to name afterwards.
    const opener = page.locator("#post-1");
    const author = await opener.getByRole("link", { name: /Petrov/ }).innerText();
    await opener.getByRole("button", { name: "Quote" }).click();

    const field = page.getByPlaceholder(/Write a reply/);
    await expect(page.getByText(`In reply to ${author}`)).toBeVisible();
    await expect(field).toHaveValue(/^> /);

    await field.fill(body);
    await page.getByRole("button", { name: "Publish" }).click();

    // The published reply carries the name of the post it answers, as a link to it.
    const published = page.locator("article").filter({ hasText: body });
    await expect(published.getByRole("link", { name: author })).toBeVisible();
  });

  test("as an admin, opens moderation and the forum settings", async ({ page }) => {
    await page.goto("/moderation");
    await expect(page.getByRole("heading", { name: "Moderation" })).toBeVisible();

    await page.goto("/admin");
    await expect(page.getByRole("heading", { name: "Forum settings" })).toBeVisible();
  });
});
