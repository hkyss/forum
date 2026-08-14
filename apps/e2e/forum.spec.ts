import { expect, test } from "@playwright/test";

/**
 * Сценарии, которые обязаны работать всегда. Данные берутся из сида: если он не
 * прогонялся, тесты честно упадут на первом же шаге, а не притворятся зелёными.
 */

const ADMIN = { email: "admin@example.com", password: "changeme" };

test.describe("гость", () => {
  test("видит открытые категории и не видит закрытую", async ({ page }) => {
    await page.goto("/");

    await expect(page.getByRole("link", { name: "Объявления" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Модераторская" })).toHaveCount(0);
  });

  test("читает тему, но ему предлагают войти вместо ответа", async ({ page }) => {
    await page.goto("/");
    await page
      .getByRole("link", { name: /Форум открыт/ })
      .first()
      .click();

    await expect(page.getByRole("heading", { name: /Форум открыт/ })).toBeVisible();
    await expect(page.getByText("Войдите, чтобы писать на форуме")).toBeVisible();
  });

  test("не попадает в модераторскую и админку", async ({ page }) => {
    expect((await page.goto("/moderation"))?.status()).toBe(404);
    expect((await page.goto("/admin"))?.status()).toBe(404);
  });

  test("ищет по форуму с учётом словоформ", async ({ page }) => {
    await page.goto("/search?q=индекс");

    await expect(page.getByText(/Найдено совпадений/)).toBeVisible();
    await expect(page.getByRole("link", { name: /Как ускорить запрос/ }).first()).toBeVisible();
  });
});

test.describe("участник", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/sign-in");
    await page.getByLabel("Электронная почта").fill(ADMIN.email);
    await page.getByLabel("Пароль").fill(ADMIN.password);
    await page.getByRole("button", { name: "Войти" }).click();
    await expect(page).toHaveURL("/");
  });

  test("создаёт тему и видит её в категории", async ({ page }) => {
    const title = `Проверка сквозного сценария ${Date.now()}`;

    await page.goto("/new?category=offtopic");
    await page.getByLabel("Заголовок").fill(title);
    await page.getByRole("textbox", { name: /Сообщение/ }).fill("Текст темы из e2e-теста.");
    await page.getByRole("button", { name: "Опубликовать" }).click();

    await expect(page.getByRole("heading", { name: title })).toBeVisible();

    await page.goto("/c/offtopic");
    await expect(page.getByRole("link", { name: title })).toBeVisible();
  });

  test("отвечает в теме и ответ появляется в ленте", async ({ page }) => {
    const body = `Ответ из e2e ${Date.now()}`;

    await page.goto("/t/vsem-privet-ia-olga");
    await page.getByPlaceholder(/Напишите ответ/).fill(body);
    await page.getByRole("button", { name: "Опубликовать" }).click();

    await expect(page.getByText(body)).toBeVisible();
  });

  test("админу доступны модераторская и настройки форума", async ({ page }) => {
    await page.goto("/moderation");
    await expect(page.getByRole("heading", { name: "Модерация" })).toBeVisible();

    await page.goto("/admin");
    await expect(page.getByRole("heading", { name: "Настройки форума" })).toBeVisible();
  });
});
