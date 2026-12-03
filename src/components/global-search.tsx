import { useEffect, useId, useRef, useState } from "react";
import {
  BookOpen,
  CalendarDays,
  CheckSquare,
  Layers,
  Search,
  SearchX,
} from "lucide-react";
import { ContentSkeleton, EmptyState } from "@telefonchy/react";
import { Dialog, Input, Kbd } from "@telefonchy/react/primitives";
import { api } from "@/lib/api";
import { messages, type Locale } from "@/lib/i18n";
import { workflowText } from "@/lib/workflow-i18n";

export type SearchResult = {
  id: string;
  title: string;
  reference: string;
  project_name?: string;
  workspace_name?: string;
  kind: "task" | "project" | "sprint" | "page";
  workspace_id: string;
  project_id: string;
  status?: string;
};

const icons = {
  task: CheckSquare,
  project: Layers,
  sprint: CalendarDays,
  page: BookOpen,
};
const kinds = ["task", "project", "sprint", "page"] as const;
const copy = {
  en: {
    navigate: "Navigate",
    open: "Open",
    clear: "Clear search",
    count: "results",
  },
  fa: {
    navigate: "جابه‌جایی",
    open: "باز کردن",
    clear: "پاک کردن جست‌وجو",
    count: "نتیجه",
  },
  ar: { navigate: "التنقل", open: "فتح", clear: "مسح البحث", count: "نتيجة" },
  "zh-CN": {
    navigate: "切换",
    open: "打开",
    clear: "清除搜索",
    count: "个结果",
  },
};

type SearchResponse = {
  term: string;
  rows: SearchResult[];
  failed?: boolean;
};

export function GlobalSearch({
  open,
  setOpen,
  locale,
  onSelect,
}: {
  open: boolean;
  setOpen: (open: boolean) => void;
  locale: Locale;
  onSelect: (result: SearchResult) => void;
}) {
  const t = workflowText(locale);
  const labels = copy[locale];
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const pendingSelection = useRef<SearchResult>(undefined);
  const [query, setQuery] = useState("");
  const [response, setResponse] = useState<SearchResponse>();
  const [active, setActive] = useState(0);
  const term = query.trim();
  const valid = term.length >= 2;
  const current = response?.term === term ? response : undefined;
  const loading = valid && !current;
  const groups = kinds
    .map((kind) => ({
      kind,
      rows: current?.rows.filter((row) => row.kind === kind) ?? [],
    }))
    .filter((group) => group.rows.length);
  const rows = groups.flatMap((group) => group.rows);
  const selection = rows[active];
  const rowId = (row: SearchResult) => id + "-" + row.kind + "-" + row.id;

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);
  useEffect(() => {
    if (!open || !valid) return;
    let activeRequest = true;
    const timer = setTimeout(async () => {
      try {
        const rows = await api<SearchResult[]>(
          "/search?q=" + encodeURIComponent(term),
        );
        if (activeRequest) setResponse({ term, rows });
      } catch {
        if (activeRequest) setResponse({ term, rows: [], failed: true });
      }
    }, 220);
    return () => {
      activeRequest = false;
      clearTimeout(timer);
    };
  }, [term, valid, open]);
  useEffect(() => {
    if (open) resultRef.current?.scrollIntoView({ block: "nearest" });
  }, [active, current, open]);

  function changeQuery(value: string) {
    if (value.trim() !== term) {
      setResponse(undefined);
      setActive(0);
    }
    setQuery(value);
  }
  function choose(row: SearchResult) {
    pendingSelection.current = row;
    setOpen(false);
  }
  function close() {
    const selected = pendingSelection.current;
    pendingSelection.current = undefined;
    changeQuery("");
    if (selected) onSelect(selected);
  }

  const count = new Intl.NumberFormat(locale).format(rows.length);
  const closeText = messages[locale].close;
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      onAfterClose={close}
      className="command-dialog"
      closeLabel={closeText}
      title={t("globalSearch")}
      description={t("searchHint")}
      footer={
        <div className="command-footer">
          <span>
            <Kbd>↑</Kbd> <Kbd>↓</Kbd> {labels.navigate}
          </span>
          <span>
            <Kbd>Enter</Kbd> {labels.open}
          </span>
          <span>
            <Kbd>Esc</Kbd> {closeText}
          </span>
        </div>
      }
    >
      <div className="command-input">
        <Input
          ref={inputRef}
          aria-label={t("globalSearch")}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={rows.length > 0}
          aria-controls={id}
          aria-activedescendant={selection && rowId(selection)}
          addonStart={<Search size={18} aria-hidden="true" />}
          placeholder={t("globalSearch")}
          value={query}
          autoComplete="off"
          maxLength={100}
          dir="auto"
          clearable
          labels={{ clear: labels.clear }}
          onClear={() => changeQuery("")}
          onChange={(event) => changeQuery(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (!rows.length || event.nativeEvent.isComposing) return;
            if (event.key === "Enter" && selection) {
              event.preventDefault();
              choose(selection);
            } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              const delta = event.key === "ArrowDown" ? 1 : -1;
              setActive((index) => (index + delta + rows.length) % rows.length);
            }
          }}
        />
      </div>
      <div className="command-results" aria-busy={loading}>
        <div role="status" className="sr-only">
          {loading
            ? t("loading")
            : rows.length
              ? count + " " + labels.count
              : ""}
        </div>
        {!rows.length &&
          (loading ? (
            <ContentSkeleton rows={3} label={t("loading")} />
          ) : (
            <EmptyState
              size="sm"
              className="k-empty--icon-plain"
              role={current?.failed ? "alert" : undefined}
              icon={valid ? <SearchX /> : <Search />}
              title={
                current?.failed
                  ? t("serverError")
                  : valid
                    ? t("noResults")
                    : t("searchMinimum")
              }
            />
          ))}
        <div
          id={id}
          role="listbox"
          aria-label={t("globalSearch")}
          hidden={!rows.length}
        >
          {groups.map(({ kind, rows }) => {
            const Icon = icons[kind];
            const headingId = id + "-" + kind;
            return (
              <div
                className="command-group"
                role="group"
                aria-labelledby={headingId}
                key={kind}
              >
                <p id={headingId}>{t(kind)}</p>
                {rows.map((row) => (
                  <div
                    className="command-result"
                    id={rowId(row)}
                    key={row.id}
                    role="option"
                    aria-selected={row === selection}
                    ref={row === selection ? resultRef : undefined}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => choose(row)}
                  >
                    <span className="command-result-icon">
                      <Icon size={16} aria-hidden="true" />
                    </span>
                    <span className="command-result-text">
                      <strong dir="auto">{row.title}</strong>
                      <small dir="auto">
                        {[
                          row.workspace_name,
                          kind !== "project" && row.project_name,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </small>
                    </span>
                    {row.reference && (
                      <bdi className="command-reference">{row.reference}</bdi>
                    )}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </Dialog>
  );
}
