import { describe, expect, it } from "vitest";
import { firstImageOf, quoteOf, renderMarkdown, toPlainText, toPlainTextWithCode } from "./index";

describe("markdown rendering", () => {
  it("strips markup able to run somebody else's code", async () => {
    const { html } = await renderMarkdown(
      'Look: <script>alert(1)</script> and <img src=x onerror="alert(2)">'
    );

    // The script's contents stay as ordinary text, and rightly so: what matters is that the
    // tag and the event handler are gone from the markup, and inert text is safe.
    expect(html).not.toContain("<script");
    expect(html).not.toContain("</script");
    expect(html).not.toContain("onerror");
    expect(html).not.toContain("<img");
  });

  it("does not let javascript: through in links", async () => {
    const { html } = await renderMarkdown("[press](javascript:alert(1))");

    expect(html).not.toContain("javascript:");
  });

  it("turns @name into a profile link and collects the mentions", async () => {
    const { html, mentions } = await renderMarkdown("Thanks, @olga and @ivan-petrov!");

    expect(html).toContain('href="/u/olga"');
    expect(html).toContain('href="/u/ivan-petrov"');
    expect(mentions).toEqual(["olga", "ivan-petrov"]);
  });

  it("leaves an at-sign inside code alone", async () => {
    const { html, mentions } = await renderMarkdown("Write to `mail@example.com`");

    expect(mentions).toEqual([]);
    expect(html).not.toContain('href="/u/example"');
  });

  it("does not treat an email address in ordinary text as a mention", async () => {
    const { mentions } = await renderMarkdown("My address is ivan@example.com, do write");

    // "ivan@" is not at the start of a word here, so it cannot be a mention.
    expect(mentions).toEqual([]);
  });

  it("keeps code blocks and marks the language", async () => {
    const { html } = await renderMarkdown("```sql\nselect 1;\n```");

    expect(html).toContain("<pre>");
    expect(html).toContain("language-sql");
  });

  it("understands GFM tables and strikethrough", async () => {
    const { html } = await renderMarkdown("| a | b |\n| - | - |\n| 1 | 2 |\n\n~~removed~~");

    expect(html).toContain("<table>");
    expect(html).toContain("<del>");
  });
});

describe("text without markup", () => {
  it("throws away code blocks, links and headings", () => {
    const plain = toPlainText("# Heading\n\n```js\nvar x = 1;\n```\n\n[text](https://a.b)");

    expect(plain).toBe("Heading text");
  });

  it("keeps what the code said when the preview is allowed to", () => {
    const plain = toPlainTextWithCode("# Heading\n\n```sql\nselect * from topics\n```\n\nafter");

    expect(plain).toBe("Heading select * from topics after");
  });

  it("leaves identifiers alone and still strips emphasis", () => {
    expect(toPlainTextWithCode("`post_id` and `bumped_at` in **bold**")).toBe(
      "post_id and bumped_at in bold"
    );
  });
});

describe("quoting", () => {
  it("formats a reply to a post and trims a long one", () => {
    const quote = quoteOf("olga", "a".repeat(600), 100);

    expect(quote.startsWith("**@olga** wrote:")).toBe(true);
    expect(quote).toContain("> ");
    expect(quote).toContain("…");
  });
});

describe("topic cover", () => {
  it("takes the first image in the text", () => {
    const body = "Introduction.\n\n![first](/files/a.png)\n\n![second](/files/b.png)";

    expect(firstImageOf(body)).toBe("/files/a.png");
  });

  it("does not count an example inside code as an image", () => {
    expect(firstImageOf("```md\n![example](/x.png)\n```")).toBeNull();
    expect(firstImageOf("Like this: `![example](/x.png)`")).toBeNull();
  });

  it("lets through only our own files and http(s)", () => {
    expect(firstImageOf("![a](/files/ok.png)")).toBe("/files/ok.png");
    expect(firstImageOf("![a](https://example.com/ok.png)")).toBe("https://example.com/ok.png");
    // The address lands in a src attribute, so everything else is discarded.
    expect(firstImageOf("![a](javascript:alert(1))")).toBeNull();
    expect(firstImageOf("![a](data:image/png;base64,AAAA)")).toBeNull();
  });

  it("text with no images has no cover", () => {
    expect(firstImageOf("Just text with a [link](/somewhere).")).toBeNull();
  });
});
