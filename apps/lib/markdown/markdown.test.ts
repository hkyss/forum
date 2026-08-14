import { describe, expect, it } from "vitest";
import { firstImageOf, quoteOf, renderMarkdown, toPlainText } from "./index";

describe("рендер markdown", () => {
  it("вырезает разметку, способную выполнить чужой код", async () => {
    const { html } = await renderMarkdown(
      'Смотрите: <script>alert(1)</script> и <img src=x onerror="alert(2)">'
    );

    // Содержимое script остаётся обычным текстом — и это правильно: важно, что
    // тега и обработчика событий в разметке нет, а инертный текст безопасен.
    expect(html).not.toContain("<script");
    expect(html).not.toContain("</script");
    expect(html).not.toContain("onerror");
    expect(html).not.toContain("<img");
  });

  it("не пропускает javascript: в ссылках", async () => {
    const { html } = await renderMarkdown("[нажми](javascript:alert(1))");

    expect(html).not.toContain("javascript:");
  });

  it("превращает @имя в ссылку на профиль и собирает упоминания", async () => {
    const { html, mentions } = await renderMarkdown("Спасибо, @olga и @ivan-petrov!");

    expect(html).toContain('href="/u/olga"');
    expect(html).toContain('href="/u/ivan-petrov"');
    expect(mentions).toEqual(["olga", "ivan-petrov"]);
  });

  it("оставляет собаку внутри кода в покое", async () => {
    const { html, mentions } = await renderMarkdown("Пишите на `mail@example.com`");

    expect(mentions).toEqual([]);
    expect(html).not.toContain('href="/u/example"');
  });

  it("не считает упоминанием адрес почты в обычном тексте", async () => {
    const { mentions } = await renderMarkdown("Мой адрес ivan@example.com, пишите");

    // «ivan@» здесь не в начале слова, поэтому упоминанием быть не может.
    expect(mentions).toEqual([]);
  });

  it("сохраняет блоки кода и размечает язык", async () => {
    const { html } = await renderMarkdown("```sql\nselect 1;\n```");

    expect(html).toContain("<pre>");
    expect(html).toContain("language-sql");
  });

  it("понимает таблицы и зачёркивание из GFM", async () => {
    const { html } = await renderMarkdown("| a | b |\n| - | - |\n| 1 | 2 |\n\n~~убрано~~");

    expect(html).toContain("<table>");
    expect(html).toContain("<del>");
  });
});

describe("текст без разметки", () => {
  it("выкидывает блоки кода, ссылки и заголовки", () => {
    const plain = toPlainText("# Заголовок\n\n```js\nvar x = 1;\n```\n\n[текст](https://a.b)");

    expect(plain).toBe("Заголовок текст");
  });
});

describe("цитата", () => {
  it("оформляет ответ на сообщение и обрезает длинное", () => {
    const quote = quoteOf("olga", "а".repeat(600), 100);

    expect(quote.startsWith("**@olga** написал:")).toBe(true);
    expect(quote).toContain("> ");
    expect(quote).toContain("…");
  });
});

describe("обложка темы", () => {
  it("берёт первую картинку текста", () => {
    const body = "Вступление.\n\n![первая](/files/a.png)\n\n![вторая](/files/b.png)";

    expect(firstImageOf(body)).toBe("/files/a.png");
  });

  it("не считает картинкой пример внутри кода", () => {
    expect(firstImageOf("```md\n![пример](/x.png)\n```")).toBeNull();
    expect(firstImageOf("Вот так: `![пример](/x.png)`")).toBeNull();
  });

  it("пропускает только свои файлы и http(s)", () => {
    expect(firstImageOf("![a](/files/ok.png)")).toBe("/files/ok.png");
    expect(firstImageOf("![a](https://example.com/ok.png)")).toBe("https://example.com/ok.png");
    // Адрес уходит в атрибут src, поэтому всё прочее отбрасывается.
    expect(firstImageOf("![a](javascript:alert(1))")).toBeNull();
    expect(firstImageOf("![a](data:image/png;base64,AAAA)")).toBeNull();
  });

  it("у текста без картинок обложки нет", () => {
    expect(firstImageOf("Просто текст со [ссылкой](/куда-то).")).toBeNull();
  });
});
