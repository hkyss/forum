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
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type Wrap = { before: string; after?: string; block?: boolean; placeholder: string };

const TOOLS: { icon: typeof Bold; title: string; wrap: Wrap }[] = [
  { icon: Bold, title: "Жирный", wrap: { before: "**", after: "**", placeholder: "текст" } },
  { icon: Italic, title: "Курсив", wrap: { before: "_", after: "_", placeholder: "текст" } },
  {
    icon: Strikethrough,
    title: "Зачёркнутый",
    wrap: { before: "~~", after: "~~", placeholder: "текст" }
  },
  { icon: Code, title: "Код", wrap: { before: "`", after: "`", placeholder: "код" } },
  {
    icon: LinkIcon,
    title: "Ссылка",
    wrap: { before: "[", after: "](https://)", placeholder: "текст ссылки" }
  },
  { icon: Quote, title: "Цитата", wrap: { before: "> ", block: true, placeholder: "цитата" } },
  { icon: List, title: "Список", wrap: { before: "- ", block: true, placeholder: "пункт" } },
  {
    icon: ListOrdered,
    title: "Нумерованный список",
    wrap: { before: "1. ", block: true, placeholder: "пункт" }
  }
];

/**
 * Редактор Markdown с тулбаром и предпросмотром. Предпросмотр рендерится на
 * сервере тем же конвейером, что и сам пост, — иначе то, что человек видит
 * перед публикацией, расходится с тем, что появится в теме.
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
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<"write" | "preview">("write");
  const [preview, setPreview] = useState("");
  const [previewing, setPreviewing] = useState(false);
  const [uploading, setUploading] = useState(0);
  const [dragging, setDragging] = useState(false);

  /** Вставляет текст на место курсора, не затирая написанное. */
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
   * Загрузка идёт по одному файлу: так первая же ошибка называет конкретный
   * файл, а не обрывает всю пачку молча.
   */
  async function uploadFiles(files: File[]) {
    if (files.length === 0) return;
    setTab("write");

    for (const file of files) {
      setUploading((count) => count + 1);

      // Место занимается сразу, чтобы человек видел, что файл принят.
      const placeholder = `\n![загружается ${file.name}]()\n`;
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
          toast.error(data.error ?? "Не удалось загрузить файл");
          onChange(value.replace(placeholder, ""));
          continue;
        }

        const markdown = data.isImage
          ? `\n![${data.name ?? "изображение"}](${data.url})\n`
          : `\n[${data.name ?? "файл"}](${data.url})\n`;

        // Заменяем именно свою заглушку: за время загрузки текст мог измениться.
        onChange((textareaRef.current?.value ?? value).replace(placeholder, markdown));
      } catch {
        toast.error(`Не удалось загрузить ${file.name}`);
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
    const selected = value.slice(selectionStart, selectionEnd) || wrap.placeholder;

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
      setPreview("<p>Не удалось построить предпросмотр</p>");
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
              key={tool.title}
              type="button"
              variant="ghost"
              size="icon"
              title={tool.title}
              aria-label={tool.title}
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
            title="Прикрепить файл"
            aria-label="Прикрепить файл"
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
            Написать
          </button>
          <button
            type="button"
            onClick={showPreview}
            className={cn(
              "rounded-md px-2.5 py-1",
              tab === "preview" ? "bg-muted font-medium" : "text-muted-foreground hover:bg-muted"
            )}
          >
            Предпросмотр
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
            // Скриншот из буфера — самый частый способ приложить картинку,
            // и он не должен требовать сохранения во временный файл.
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
              Отпустите, чтобы прикрепить
            </div>
          ) : null}
        </div>
      ) : (
        <div className="min-h-32 p-3">
          {previewing ? (
            <p className="text-sm text-muted-foreground">Строим предпросмотр…</p>
          ) : preview ? (
            <div className="prose-post text-[15px]" dangerouslySetInnerHTML={{ __html: preview }} />
          ) : (
            <p className="text-sm text-muted-foreground">Пока нечего показывать</p>
          )}
        </div>
      )}
    </div>
  );
}
