"use client";

import {
  Bold,
  Code,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
  Loader2,
  Paperclip,
  Quote,
  Strikethrough
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type Wrap = { before: string; after?: string; block?: boolean; sample: string };

/** Toolbar buttons. `key` names the label in the catalogue under `editor.tools`. */
const TOOLS: { icon: typeof Bold; key: string; wrap: Wrap }[] = [
  { icon: Bold, key: "bold", wrap: { before: "**", after: "**", sample: "text" } },
  { icon: Italic, key: "italic", wrap: { before: "_", after: "_", sample: "text" } },
  {
    icon: Strikethrough,
    key: "strike",
    wrap: { before: "~~", after: "~~", sample: "text" }
  },
  { icon: Code, key: "code", wrap: { before: "`", after: "`", sample: "code" } },
  {
    icon: LinkIcon,
    key: "link",
    wrap: { before: "[", after: "](https://)", sample: "link text" }
  },
  { icon: Quote, key: "quote", wrap: { before: "> ", block: true, sample: "quote" } },
  { icon: List, key: "bullets", wrap: { before: "- ", block: true, sample: "item" } },
  {
    icon: ListOrdered,
    key: "numbers",
    wrap: { before: "1. ", block: true, sample: "item" }
  }
];

/**
 * A Markdown editor with a toolbar and a preview. The preview is rendered on the server by
 * the same pipeline as the post itself — otherwise what a person sees before publishing
 * drifts from what actually lands in the topic.
 */
export function MarkdownEditor({
  value,
  onChange,
  placeholder,
  minRows = 6,
  autoFocus,
  id
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  minRows?: number;
  autoFocus?: boolean;
  id?: string;
}) {
  const t = useTranslations("editor");
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<"write" | "preview">("write");
  const [preview, setPreview] = useState("");
  const [previewing, setPreviewing] = useState(false);
  const [uploading, setUploading] = useState(0);
  const [dragging, setDragging] = useState(false);

  /** Inserts text at the caret without overwriting what is already there. */
  function insertAtCaret(text: string) {
    const field = textareaRef.current;
    const at = field?.selectionStart ?? value.length;
    const next = `${value.slice(0, at)}${text}${value.slice(field?.selectionEnd ?? at)}`;
    onChange(next);

    requestAnimationFrame(() => {
      field?.focus();
      const caret = at + text.length;
      field?.setSelectionRange(caret, caret);
    });
  }

  /**
   * Files upload one at a time: that way the first failure names the file it happened on
   * instead of silently cutting the whole batch short.
   */
  async function uploadFiles(files: File[]) {
    if (files.length === 0) return;
    setTab("write");

    for (const file of files) {
      setUploading((count) => count + 1);

      // The slot is taken immediately so the person can see the file was accepted.
      const placeholder = `\n![${t("uploading")} ${file.name}]()\n`;
      insertAtCaret(placeholder);

      try {
        const form = new FormData();
        form.set("file", file);
        form.set("kind", "attachment");

        const response = await fetch("/api/uploads", { method: "POST", body: form });
        const data = (await response.json()) as {
          url?: string;
          name?: string;
          isImage?: boolean;
          error?: string;
        };

        if (!response.ok || !data.url) {
          toast.error(data.error ?? t("uploadFailed"));
          onChange(value.replace(placeholder, ""));
          continue;
        }

        const markdown = data.isImage
          ? `\n![${data.name ?? t("image")}](${data.url})\n`
          : `\n[${data.name ?? t("file")}](${data.url})\n`;

        // Replace this upload's own placeholder: the text may have changed while it ran.
        onChange((textareaRef.current?.value ?? value).replace(placeholder, markdown));
      } catch {
        toast.error(t("uploadFailedNamed", { name: file.name }));
        onChange((textareaRef.current?.value ?? value).replace(placeholder, ""));
      } finally {
        setUploading((count) => count - 1);
      }
    }
  }

  function applyWrap(wrap: Wrap) {
    const field = textareaRef.current;
    if (!field) return;

    const { selectionStart, selectionEnd } = field;
    const selected = value.slice(selectionStart, selectionEnd) || wrap.sample;

    const inserted = wrap.block
      ? selected
          .split("\n")
          .map((line) => `${wrap.before}${line}`)
          .join("\n")
      : `${wrap.before}${selected}${wrap.after ?? ""}`;

    const next = value.slice(0, selectionStart) + inserted + value.slice(selectionEnd);
    onChange(next);

    requestAnimationFrame(() => {
      field.focus();
      const caret = selectionStart + inserted.length;
      field.setSelectionRange(caret, caret);
    });
  }

  async function showPreview() {
    setTab("preview");
    setPreviewing(true);
    try {
      const response = await fetch("/api/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: value })
      });
      const data = (await response.json()) as { html?: string };
      setPreview(data.html ?? "");
    } catch {
      setPreview(`<p>${t("previewFailed")}</p>`);
    } finally {
      setPreviewing(false);
    }
  }

  return (
    <div className="rounded-md border border-input">
      <div className="flex flex-wrap items-center gap-0.5 border-b border-border p-1">
        <div className="flex items-center gap-0.5">
          {TOOLS.map((tool) => (
            <Button
              key={tool.key}
              type="button"
              variant="ghost"
              size="icon"
              title={t(`tools.${tool.key}`)}
              aria-label={t(`tools.${tool.key}`)}
              className="size-8"
              onClick={() => applyWrap(tool.wrap)}
            >
              <tool.icon />
            </Button>
          ))}

          <Button
            type="button"
            variant="ghost"
            size="icon"
            title={t("attach")}
            aria-label={t("attach")}
            className="size-8"
            disabled={uploading > 0}
            onClick={() => fileInputRef.current?.click()}
          >
            {uploading > 0 ? <Loader2 className="animate-spin" /> : <Paperclip />}
          </Button>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            hidden
            onChange={(event) => {
              void uploadFiles([...(event.target.files ?? [])]);
              event.target.value = "";
            }}
          />
        </div>

        <div className="ml-auto flex items-center gap-0.5 text-sm">
          <button
            type="button"
            onClick={() => setTab("write")}
            className={cn(
              "rounded-md px-2.5 py-1",
              tab === "write" ? "bg-muted font-medium" : "text-muted-foreground hover:bg-muted"
            )}
          >
            {t("write")}
          </button>
          <button
            type="button"
            onClick={showPreview}
            className={cn(
              "rounded-md px-2.5 py-1",
              tab === "preview" ? "bg-muted font-medium" : "text-muted-foreground hover:bg-muted"
            )}
          >
            {t("preview")}
          </button>
        </div>
      </div>

      {tab === "write" ? (
        <div
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            void uploadFiles([...event.dataTransfer.files]);
          }}
          className={cn("relative", dragging && "bg-accent/40")}
        >
          <Textarea
            id={id}
            ref={textareaRef}
            value={value}
            autoFocus={autoFocus}
            onChange={(event) => onChange(event.target.value)}
            // A screenshot from the clipboard is the most common way to attach a picture,
            // and it should not require saving to a temporary file first.
            onPaste={(event) => {
              const files = [...event.clipboardData.files];
              if (files.length === 0) return;
              event.preventDefault();
              void uploadFiles(files);
            }}
            placeholder={placeholder}
            rows={minRows}
            className="rounded-none border-0 focus-visible:outline-none"
          />

          {dragging ? (
            <div className="pointer-events-none absolute inset-2 flex items-center justify-center rounded-md border-2 border-dashed border-primary text-sm text-primary">
              {t("dropHere")}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="min-h-32 p-3">
          {previewing ? (
            <p className="text-sm text-muted-foreground">{t("previewBuilding")}</p>
          ) : preview ? (
            <div className="prose-post text-[15px]" dangerouslySetInnerHTML={{ __html: preview }} />
          ) : (
            <p className="text-sm text-muted-foreground">{t("previewEmpty")}</p>
          )}
        </div>
      )}
    </div>
  );
}
