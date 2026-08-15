import rehypeHighlight from "rehype-highlight";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import rehypeStringify from "rehype-stringify";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified } from "unified";

/**
 * Post markup. Markdown is stored, sanitised HTML is served — so no user input reaches the
 * markup uncleaned, and this is the only place where that is guaranteed.
 */

/** A member's name in a mention: Latin letters, digits, a dash, an underscore. */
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
 * Turns @username into a link to a profile. It works on the tree rather than on the string:
 * text inside code blocks lives in code/inlineCode nodes the walk does not enter, so an "@" in
 * a code example stays what it is.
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

/** Allow only what posts need, plus the code-highlighting classes. */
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
  /** The mentioned names in lower case, without the "@". */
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
 * Text without markup — for previews in a topic list, for letters and for meta descriptions.
 * Deliberately crude: precision is not needed here, and an extra walk over the tree is.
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
 * The same, except the words inside code survive — for a search snippet and for the previews
 * that quote a post back to its author. A match often sits inside a fenced example, and a
 * snippet that swallows the very words somebody searched for is worse than one that shows
 * them without their backticks.
 *
 * Emphasis is stripped only where a marker actually closes and neither end is glued to a
 * word: `select * from` keeps its asterisk and `post_id` keeps its underscore, which the
 * cruder pass above would eat now that code is no longer thrown away whole.
 */
export function toPlainTextWithCode(markdown: string): string {
  return markdown
    .replace(/```[^\n]*\n?/g, " ")
    .replace(/`/g, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^>\s?/gm, "")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/(?<![\w*_~])(\*\*|__|~~|\*|_)(?=\S)([\s\S]*?\S)\1(?![\w*_~])/g, "$2")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/\|/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The first image in the text is a topic's cover in the gallery view. It is looked for in the
 * source markdown rather than in the rendered HTML: a cover has no markup, it needs an address.
 *
 * Images inside code blocks do not count: there `![…](…)` is an example, not a picture.
 */
export function firstImageOf(markdown: string): string | null {
  const withoutCode = markdown.replace(/```[\s\S]*?```/g, " ").replace(/`[^`]*`/g, " ");
  const match = /!\[[^\]]*\]\(\s*(\S+?)(?:\s+"[^"]*")?\s*\)/.exec(withoutCode);
  if (!match) return null;

  const url = match[1];

  // The link lands in a src attribute, so only what is known to be safe passes: our own files
  // and plain http(s).
  if (url.startsWith("/") || /^https?:\/\//i.test(url)) return url.slice(0, 500);

  return null;
}

/** A post quote for the reply button: author, link and the text under a ">". */
export function quoteOf(author: string, body: string, limit = 500): string {
  const trimmed = body.length > limit ? `${body.slice(0, limit).trimEnd()}…` : body;
  const quoted = trimmed
    .split("\n")
    .map((line) => `> ${line}`)
    .join("\n");
  return `**@${author}** wrote:\n${quoted}\n\n`;
}
