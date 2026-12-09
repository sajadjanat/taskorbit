import { useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "./ui/button";
import { localeDirection, type Locale } from "@/lib/i18n";
import { collaborationMessages } from "@/lib/collaboration-i18n";

export function TaskPage<T>({
  items,
  pageSize,
  locale,
  children,
}: {
  items: readonly T[];
  pageSize: number;
  locale: Locale;
  children: (items: readonly T[], controls: ReactNode) => ReactNode;
}) {
  const [page, setPage] = useState(0);
  const last = Math.max(0, Math.ceil(items.length / pageSize) - 1);
  const current = Math.min(page, last);
  const start = current * pageSize;
  const end = Math.min(start + pageSize, items.length);
  const rtl = localeDirection(locale) === "rtl";
  const Previous = rtl ? ChevronRight : ChevronLeft;
  const Next = rtl ? ChevronLeft : ChevronRight;
  const copy = collaborationMessages[locale];
  const label = `${(start + 1).toLocaleString(locale)}–${end.toLocaleString(locale)} / ${items.length.toLocaleString(locale)}`;
  const controls = last > 0 && (
    <div className="task-page-controls">
      <Button
        type="button"
        variant="outline"
        size="icon-sm"
        aria-label={copy.previousTasks}
        title={copy.previousTasks}
        disabled={current === 0}
        onClick={() => setPage(current - 1)}
      >
        <Previous aria-hidden="true" />
      </Button>
      <bdi dir="ltr" aria-live="polite">
        {label}
      </bdi>
      <Button
        type="button"
        variant="outline"
        size="icon-sm"
        aria-label={copy.nextTasks}
        title={copy.nextTasks}
        disabled={current === last}
        onClick={() => setPage(current + 1)}
      >
        <Next aria-hidden="true" />
      </Button>
    </div>
  );
  return children(items.slice(start, end), controls);
}
