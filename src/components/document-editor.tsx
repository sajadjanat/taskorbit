import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { Button } from "@telefonchy/react";
import { Textarea } from "@telefonchy/react/primitives";
import {
  Bold,
  CodeXml,
  Heading2,
  Italic,
  Link2,
  List,
  ListChecks,
  ListOrdered,
  Quote,
  Table2,
} from "lucide-react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Locale } from "../lib/i18n";

const tools = [
  { id: "heading", icon: Heading2, prefix: "## " },
  { id: "bold", icon: Bold, wrap: "**" },
  { id: "italic", icon: Italic, wrap: "_" },
  { id: "list", icon: List, prefix: "- " },
  { id: "ordered", icon: ListOrdered, prefix: "1. " },
  { id: "checklist", icon: ListChecks, prefix: "- [ ] " },
  { id: "quote", icon: Quote, prefix: "> " },
  { id: "link", icon: Link2 },
  { id: "code", icon: CodeXml },
  { id: "table", icon: Table2 },
] as const;
type Tool = (typeof tools)[number];
const limit = 30000;
const fence = "```";

const copy = {
  en: {
    write: "Write",
    preview: "Preview",
    sideBySide: "Side by side",
    empty: "The document is empty.",
    formatting: "Document formatting",
    placeholder: "Start writing or choose a format from the toolbar",
    heading: "Heading",
    bold: "Bold",
    italic: "Italic",
    list: "Bulleted list",
    ordered: "Numbered list",
    checklist: "Checklist",
    quote: "Quote",
    link: "Link",
    code: "Code block",
    table: "Table",
    column: "Column",
  },
  fa: {
    write: "نوشتن",
    preview: "پیش‌نمایش",
    sideBySide: "نمای هم‌زمان",
    empty: "مستند هنوز متنی ندارد.",
    formatting: "قالب‌بندی مستند",
    placeholder: "شروع به نوشتن کن یا از نوار ابزار قالبی انتخاب کن",
    heading: "عنوان بخش",
    bold: "پررنگ",
    italic: "مورب",
    list: "فهرست نشانه‌دار",
    ordered: "فهرست شماره‌دار",
    checklist: "چک‌لیست",
    quote: "نقل‌قول",
    link: "پیوند",
    code: "بلوک کد",
    table: "جدول",
    column: "ستون",
  },
  ar: {
    write: "كتابة",
    preview: "معاينة",
    sideBySide: "جنبًا إلى جنب",
    empty: "المستند فارغ.",
    formatting: "تنسيق المستند",
    placeholder: "ابدأ الكتابة أو اختر تنسيقًا من شريط الأدوات",
    heading: "عنوان",
    bold: "غامق",
    italic: "مائل",
    list: "قائمة نقطية",
    ordered: "قائمة مرقمة",
    checklist: "قائمة تحقق",
    quote: "اقتباس",
    link: "رابط",
    code: "كتلة كود",
    table: "جدول",
    column: "عمود",
  },
  "zh-CN": {
    write: "编辑",
    preview: "预览",
    sideBySide: "并排显示",
    empty: "文档暂无内容。",
    formatting: "文档格式",
    placeholder: "开始写作或使用工具栏选择格式",
    heading: "标题",
    bold: "粗体",
    italic: "斜体",
    list: "无序列表",
    ordered: "有序列表",
    checklist: "任务列表",
    quote: "引用",
    link: "链接",
    code: "代码块",
    table: "表格",
    column: "列",
  },
};

export function DocumentMarkdown({ value }: { value: string }) {
  return (
    <div className="document-markdown" dir="auto">
      <Markdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        components={{
          a: ({ node: _node, ...props }) => (
            <a {...props} target="_blank" rel="noopener noreferrer" />
          ),
          table: ({ node: _node, ...props }) => (
            <div className="document-table">
              <table {...props} />
            </div>
          ),
        }}
        disallowedElements={["img"]}
      >
        {value}
      </Markdown>
    </div>
  );
}

export function DocumentEditor({
  locale,
  label,
  value,
  onChange,
}: {
  locale: Locale;
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const c = copy[locale];
  const id = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const pendingSelection = useRef<[number, number] | null>(null);
  const [mode, setMode] = useState<"write" | "preview" | "sideBySide">("write");

  useLayoutEffect(() => {
    const selection = pendingSelection.current;
    pendingSelection.current = null;
    if (!field.current || !selection) return;
    field.current.focus();
    field.current.setSelectionRange(...selection);
  }, [value]);

  function apply(tool: Tool) {
    const textarea = field.current;
    if (!textarea) return;
    let { selectionStart: start, selectionEnd: end } = textarea;
    const selection = value.slice(start, end);
    let insert: string;
    let caretStart = start;
    let caretEnd = end;
    if ("wrap" in tool) {
      insert = tool.wrap + selection + tool.wrap;
      caretStart += tool.wrap.length;
      caretEnd += tool.wrap.length;
    } else if ("prefix" in tool) {
      start = start === 0 ? 0 : value.lastIndexOf("\n", start - 1) + 1;
      const lineEnd = value.indexOf(
        "\n",
        end > start && value[end - 1] === "\n" ? end - 1 : end,
      );
      end = lineEnd === -1 ? value.length : lineEnd;
      insert = value
        .slice(start, end)
        .split("\n")
        .map((line) => tool.prefix + line)
        .join("\n");
      caretStart = caretEnd = start + insert.length;
    } else if (tool.id === "link") {
      const text = selection || c.link;
      insert = "[" + text + "](https://)";
      caretStart = start + text.length + 3;
      caretEnd = caretStart + 8;
    } else {
      const leading = start > 0 && value[start - 1] !== "\n" ? "\n\n" : "";
      const trailing = value[end] === "\n" ? "" : "\n";
      if (tool.id === "code") {
        insert = leading + fence + "\n" + selection + "\n" + fence + trailing;
        caretStart = start + leading.length + fence.length + 1;
        caretEnd = caretStart + selection.length;
      } else {
        insert =
          leading +
          "| " +
          c.column +
          " 1 | " +
          c.column +
          " 2 |\n| --- | --- |\n| " +
          selection +
          " |  |" +
          trailing;
        caretStart = caretEnd = start + insert.length - trailing.length - 4;
      }
    }
    const next = value.slice(0, start) + insert + value.slice(end);
    if (next.length > limit) return;
    pendingSelection.current = [caretStart, caretEnd];
    onChange(next);
  }

  function shortcut(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey)
      return;
    const key = event.key.toLowerCase();
    const tool =
      key === "b"
        ? tools[1]
        : key === "i"
          ? tools[2]
          : key === "k"
            ? tools[7]
            : undefined;
    if (!tool) return;
    event.preventDefault();
    apply(tool);
  }

  return (
    <div className="document-editor" aria-label={label} role="group">
      <div className="document-editor-header">
        <label htmlFor={id}>{label}</label>
        <div className="document-editor-modes" role="group" aria-label={label}>
          {(["write", "preview", "sideBySide"] as const).map((next) => (
            <Button
              key={next}
              size="sm"
              variant={mode === next ? "secondary" : "tertiary"}
              aria-pressed={mode === next}
              onClick={() => setMode(next)}
            >
              {c[next]}
            </Button>
          ))}
        </div>
      </div>
      {mode !== "preview" && (
        <div
          className="document-toolbar"
          role="group"
          aria-label={c.formatting}
        >
          {tools.map(({ icon: Icon, ...entry }, index) => (
            <Button
              key={entry.id}
              variant="tertiary"
              size="sm"
              iconOnly
              aria-label={c[entry.id]}
              title={c[entry.id]}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => apply(tools[index])}
            >
              <Icon size={16} aria-hidden="true" />
            </Button>
          ))}
        </div>
      )}
      <div className="document-editor-content" data-mode={mode}>
        {mode !== "preview" && (
          <Textarea
            ref={field}
            id={id}
            dir="auto"
            rows={13}
            maxLength={limit}
            placeholder={c.placeholder}
            value={value}
            onChange={(event) => onChange(event.currentTarget.value)}
            onKeyDown={shortcut}
          />
        )}
        {mode !== "write" && (
          <section aria-label={c.preview} className="document-preview">
            {value.trim() ? (
              <DocumentMarkdown value={value} />
            ) : (
              <p className="muted">{c.empty}</p>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
