import rehypeHighlight from "rehype-highlight";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import rehypeStringify from "rehype-stringify";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified } from "unified";

/**
 * Разметка постов. Хранится markdown, отдаётся санитизированный HTML — поэтому
 * ни один пользовательский ввод не попадает в разметку неочищенным, и здесь
 * единственное место, где это гарантируется.
 */

/** Имя участника в упоминании: латиница, цифры, дефис, подчёркивание. */
const MENTION_PATTERN = /(^|[\s(])@([a-z0-9][a-z0-9_-]{1,29})\b/gi;

type MdNode = {
  type: string;
  value?: string;
  url?: string;
  title?: string;
  data?: Record<string, unknown>;
  children?: MdNode[];
};

/**
 * Превращает @username в ссылку на профиль. Работает на дереве, а не на строке:
 * текст внутри код-блоков лежит в узлах code/inlineCode, куда обход не заходит,
 * и «@» в примере кода остаётся собой.
 */
function remarkMentions(collected: Set<string>) {
  return () => (tree: MdNode) => {
    const walk = (node: MdNode) => {
      if (!node.children) return;

      const next: MdNode[] = [];
      for (const child of node.children) {
        if (child.type !== "text" || !child.value) {
          walk(child);
          next.push(child);
          continue;
        }

        const value = child.value;
        let cursor = 0;
        let matched = false;
        MENTION_PATTERN.lastIndex = 0;

        for (let m = MENTION_PATTERN.exec(value); m; m = MENTION_PATTERN.exec(value)) {
          matched = true;
          const [full, prefix, username] = m;
          const start = m.index + prefix.length;

          if (start > cursor) {
            next.push({ type: "text", value: value.slice(cursor, start) });
          }

          collected.add(username.toLowerCase());
          next.push({
            type: "link",
            url: `/u/${username.toLowerCase()}`,
            data: { hProperties: { className: ["mention"] } },
            children: [{ type: "text", value: `@${username}` }]
          });

          cursor = m.index + full.length;
        }

        if (!matched) {
          next.push(child);
          continue;
        }

        if (cursor < value.length) {
          next.push({ type: "text", value: value.slice(cursor) });
        }
      }

      node.children = next;
    };

    walk(tree);
  };
}

/** Разрешаем только то, что нужно постам, плюс классы подсветки кода. */
const sanitizeSchema: typeof defaultSchema = {
  ...defaultSchema,
  attributes: {
    ...defaultSchema.attributes,
    code: [...(defaultSchema.attributes?.code ?? []), ["className", /^language-./, "hljs"]],
    span: [...(defaultSchema.attributes?.span ?? []), ["className", /^hljs-./]],
    a: [...(defaultSchema.attributes?.a ?? []), ["className", "mention"], "rel", "target"],
    img: [...(defaultSchema.attributes?.img ?? []), "loading", "width", "height"],
    input: [...(defaultSchema.attributes?.input ?? []), "type", "checked", "disabled"]
  },
  tagNames: [...(defaultSchema.tagNames ?? []), "del", "input"]
};

export type RenderedMarkdown = {
  html: string;
  /** Упомянутые имена в нижнем регистре, без «@». */
  mentions: string[];
};

export async function renderMarkdown(source: string): Promise<RenderedMarkdown> {
  const mentions = new Set<string>();

  const file = await unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkMentions(mentions))
    .use(remarkRehype)
    .use(rehypeSanitize, sanitizeSchema)
    .use(rehypeHighlight, { detect: true, ignoreMissing: true })
    .use(rehypeStringify)
    .process(source);

  return { html: String(file), mentions: [...mentions] };
}

/**
 * Текст без разметки — для превью в списке тем, писем и мета-описаний.
 * Намеренно грубая: точность здесь не нужна, а лишний проход по дереву — нужен.
 */
export function toPlainText(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`]*`/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^>\s?/gm, "")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/[*_~]{1,3}/g, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/\|/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Первая картинка текста — обложка темы в галерейном виде. Ищется по исходному
 * markdown, а не по отрендеренному HTML: у обложки нет разметки, ей нужен адрес.
 *
 * Картинки внутри блоков кода не считаются: там `![…](…)` — это пример, а не
 * изображение.
 */
export function firstImageOf(markdown: string): string | null {
  const withoutCode = markdown.replace(/```[\s\S]*?```/g, " ").replace(/`[^`]*`/g, " ");
  const match = /!\[[^\]]*\]\(\s*(\S+?)(?:\s+"[^"]*")?\s*\)/.exec(withoutCode);
  if (!match) return null;

  const url = match[1];

  // Ссылка попадёт в атрибут src, поэтому пропускаем только то, что заведомо
  // безопасно: свои файлы и обычный http(s).
  if (url.startsWith("/") || /^https?:\/\//i.test(url)) return url.slice(0, 500);

  return null;
}

/** Цитата поста для кнопки «ответить»: автор, ссылка и текст под «>». */
export function quoteOf(author: string, body: string, limit = 500): string {
  const trimmed = body.length > limit ? `${body.slice(0, limit).trimEnd()}…` : body;
  const quoted = trimmed
    .split("\n")
    .map((line) => `> ${line}`)
    .join("\n");
  return `**@${author}** написал:\n${quoted}\n\n`;
}
