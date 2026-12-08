import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type Dispatch,
  type SetStateAction,
} from "react";
import {
  Bell,
  CheckCheck,
  ListChecks,
  Upload,
  Download,
  ArrowUpRight,
  BarChart3,
  LoaderCircle,
  FileJson,
  Repeat2,
  CalendarDays,
  CircleDot,
  CircleCheck,
  Clock,
  Flag,
  MessageSquare,
  TriangleAlert,
  UserRound,
  X,
} from "lucide-react";
import { api, ApiError, type Task, type User, type Sprint } from "@/lib/api";
import { messages, type Locale } from "@/lib/i18n";
import { formatDisplayDate } from "@/lib/display-date";
import { workflowText } from "@/lib/workflow-i18n";
import { Button } from "./ui/button";
import type { SearchResult } from "./global-search";
import { collaborationMessages } from "@/lib/collaboration-i18n";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
} from "./ui/dialog";

type Navigate = (result: SearchResult) => void;
const statuses = ["backlog", "todo", "doing", "review", "done", "cancelled"];
const priorities = ["urgent", "high", "medium", "low", "none"];
const errorText = (e: unknown, t: (key: string) => string) =>
  t(
    e instanceof ApiError && e.status === 409
      ? "refreshConflict"
      : "serverError",
  );
const dateText = (value: unknown, locale: Locale) =>
  formatDisplayDate(value, locale) ?? "–";

type Notification = {
  id: string;
  task_id: string;
  title: string;
  reference: string;
  project_id: string;
  workspace_id: string;
  kind: string;
  read: number;
  actor: string | null;
  created_at: string | null;
};
const notificationIcons = {
  assigned: UserRound,
  comment: MessageSquare,
  completed: CircleCheck,
  due: Clock,
  overdue: TriangleAlert,
};

export function Inbox({
  locale,
  revision,
  onSelect,
}: {
  locale: Locale;
  revision: number;
  onSelect: Navigate;
}) {
  const t = workflowText(locale);
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<{ items: Notification[]; unread: number }>({
    items: [],
    unread: 0,
  });
  const [filter, setFilter] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState({ x: 0, y: 64 });
  useLayoutEffect(() => {
    if (!open) return;
    const position = () => {
      const rect = trigger.current?.getBoundingClientRect();
      if (rect) setAnchor({ x: rect.left + rect.width / 2, y: rect.bottom });
    };
    position();
    window.addEventListener("resize", position);
    return () => window.removeEventListener("resize", position);
  }, [open]);
  useEffect(() => {
    let active = true;
    const load = () =>
      api<typeof data>("/notifications")
        .then((value) => {
          if (active) {
            setData(value);
            setError("");
          }
        })
        .catch((e) => {
          if (active) setError(errorText(e, t));
        });
    void load();
    const timer = setInterval(() => {
      if (!document.hidden) void load();
    }, 60000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [revision, open, locale]);
  async function read(notification?: Notification) {
    if (busy) return;
    setBusy(true);
    try {
      await api(
        notification
          ? `/notifications/${notification.id}/read`
          : "/notifications/read",
        "POST",
      );
      setData(await api<typeof data>("/notifications"));
      if (notification) {
        setOpen(false);
        onSelect({ ...notification, id: notification.task_id, kind: "task" });
      }
    } catch (e) {
      setError(errorText(e, t));
    } finally {
      setBusy(false);
    }
  }
  const items = data.items.filter((n) => !filter || !n.read);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          ref={trigger}
          variant="ghost"
          size="icon"
          className="inbox-trigger"
          aria-label={`${t("inbox")}${data.unread ? ` (${data.unread})` : ""}`}
        >
          <Bell size={18} />
          {data.unread > 0 && (
            <span className="inbox-count">
              {data.unread > 99 ? "99+" : data.unread}
            </span>
          )}
        </Button>
      </DialogTrigger>
      <DialogContent
        className="inbox-dialog"
        showCloseButton={false}
        style={
          {
            "--inbox-anchor": `${anchor.x}px`,
            "--inbox-top": `${anchor.y + 10}px`,
          } as CSSProperties
        }
      >
        <DialogHeader className="inbox-header">
          <span className="inbox-header-icon" aria-hidden="true">
            <Bell size={21} />
          </span>
          <div className="inbox-heading">
            <DialogTitle>{t("inbox")}</DialogTitle>
            <DialogDescription>{t("inboxHint")}</DialogDescription>
          </div>
          <DialogClose asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label={messages[locale].close}
            >
              <X size={17} />
            </Button>
          </DialogClose>
        </DialogHeader>
        <div className="inbox-toolbar">
          <div className="inbox-filters">
            <Button
              size="sm"
              variant={filter ? "ghost" : "secondary"}
              aria-pressed={!filter}
              onClick={() => setFilter(false)}
            >
              {t("all")}
            </Button>
            <Button
              size="sm"
              variant={filter ? "secondary" : "ghost"}
              aria-pressed={filter}
              onClick={() => setFilter(true)}
            >
              {t("unread")}
              <span className="inbox-filter-count">{data.unread}</span>
            </Button>
          </div>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy || !data.unread}
            onClick={() => void read()}
          >
            <CheckCheck size={15} />
            {t("markAllRead")}
          </Button>
        </div>
        <div className="inbox-items">
          {error && (
            <p className="workflow-error" role="alert">
              {error}
            </p>
          )}
          {items.length ? (
            items.map((n) => {
              const Icon =
                notificationIcons[n.kind as keyof typeof notificationIcons] ??
                Bell;
              return (
                <button
                  key={n.id}
                  className={`inbox-item ${!n.read ? "is-unread" : ""}`}
                  disabled={busy}
                  onClick={() => void read(n)}
                >
                  <span className="inbox-item-icon" aria-hidden="true">
                    <Icon size={16} />
                  </span>
                  <span className="inbox-item-text">
                    <small>
                      {t(n.kind)}
                      {n.actor ? ` · ${n.actor}` : ""}
                    </small>
                    <strong>{n.title}</strong>
                    <small dir="auto">
                      {n.reference} · {dateText(n.created_at, locale)}
                    </small>
                  </span>
                  <span className="inbox-item-end" aria-hidden="true">
                    {!n.read && <span className="notification-dot" />}
                    <ArrowUpRight className="inbox-item-arrow" size={15} />
                  </span>
                </button>
              );
            })
          ) : (
            <div className="workflow-empty inbox-empty">
              <span className="inbox-header-icon" aria-hidden="true">
                <Bell size={19} />
              </span>
              <p>{t("inboxEmpty")}</p>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

const bulkLimit = 100;
type BulkField = "status" | "priority" | "assignee_id" | "sprint_id";

export function BulkActions({
  projectId,
  tasks,
  members,
  sprints,
  locale,
  after,
  selection,
  onSelection,
  busy,
  onBusy,
}: {
  projectId: string;
  tasks: Task[];
  members: User[];
  sprints: Sprint[];
  locale: Locale;
  after: () => Promise<void>;
  selection: Map<string, number> | null;
  onSelection: Dispatch<SetStateAction<Map<string, number> | null>>;
  busy: boolean;
  onBusy: (busy: boolean) => void;
}) {
  const t = workflowText(locale);
  const copy = collaborationMessages[locale];
  const closeLabel = messages[locale].close;
  const trigger = useRef<HTMLButtonElement>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const format = new Intl.NumberFormat(locale);
  const count = selection?.size ?? 0;
  const actions = [
    {
      field: "status",
      icon: CircleDot,
      options: statuses.map((id) => ({ id, name: t(id) })),
    },
    {
      field: "priority",
      icon: Flag,
      options: priorities.map((id) => ({ id, name: t(id) })),
    },
    {
      field: "assignee_id",
      icon: UserRound,
      options: [{ id: "", name: t("unassigned") }, ...members],
    },
    {
      field: "sprint_id",
      icon: CalendarDays,
      options: [{ id: "", name: copy.noSprint }, ...sprints],
    },
  ] as const;

  function toggle() {
    setNotice("");
    setError("");
    onSelection(selection ? null : new Map());
    trigger.current?.focus();
  }

  async function apply(field: BulkField, value: string) {
    if (!selection?.size || busy) return;
    onBusy(true);
    setError("");
    setNotice("");
    try {
      await api(`/projects/${projectId}/tasks/bulk`, "POST", {
        tasks: [...selection].map(([id, version]) => ({ id, version })),
        changes: { [field]: value || null },
      });
      onSelection((current) => (current === selection ? new Map() : current));
      setNotice(t("bulkSaved"));
      await after().catch(() => setError(t("serverError")));
    } catch (reason) {
      setError(errorText(reason, t));
    } finally {
      onBusy(false);
    }
  }

  const selectable = tasks.slice(0, bulkLimit);
  const allSelected =
    !!selectable.length && selectable.every((task) => selection?.has(task.id));
  const selectLabel = allSelected
    ? copy.clearTaskSelection
    : tasks.length > bulkLimit
      ? copy.selectFirstTasks
      : t("selectAll");
  return (
    <>
      <Button
        ref={trigger}
        variant={selection ? "secondary" : "outline"}
        size="icon"
        disabled={busy || (!tasks.length && !selection)}
        className="bulk-trigger"
        aria-label={t("bulkActions")}
        aria-pressed={!!selection}
        title={t("bulkActions")}
        onClick={toggle}
      >
        <ListChecks size={16} aria-hidden="true" />
      </Button>
      {selection && (
        <div
          className="bulk-toolbar"
          role="group"
          aria-label={t("bulkActions")}
          aria-busy={busy}
        >
          <div className="bulk-toolbar-message">
            <span role="status">
              {count
                ? format.format(count) + " " + t("selected")
                : notice || t("selectItems")}
            </span>
            {error && (
              <span className="workflow-error" role="alert">
                {error}
              </span>
            )}
          </div>
          <div className="bulk-toolbar-buttons">
            <Button
              size="icon"
              variant="ghost"
              aria-label={selectLabel}
              title={selectLabel}
              disabled={busy || !selectable.length}
              onClick={() => {
                setNotice("");
                setError("");
                onSelection(
                  allSelected
                    ? new Map()
                    : new Map(
                        selectable.map((task) => [
                          task.id,
                          selection.get(task.id) ?? task.version,
                        ]),
                      ),
                );
              }}
            >
              <ListChecks size={17} aria-hidden="true" />
            </Button>
            {actions.map(({ field, icon: Icon, options }) => {
              const label = t(field);
              return (
                <DropdownMenu key={field}>
                  <DropdownMenuTrigger asChild>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={label}
                      title={label}
                      disabled={!count || busy}
                    >
                      <Icon size={17} aria-hidden="true" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    side="top"
                    align="center"
                    className="bulk-action-menu"
                  >
                    <DropdownMenuLabel>{label}</DropdownMenuLabel>
                    {options.map((option) => (
                      <DropdownMenuItem
                        key={option.id}
                        onSelect={() => void apply(field, option.id)}
                      >
                        {option.name}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              );
            })}
            <Button
              size="icon"
              variant="ghost"
              aria-label={closeLabel}
              title={closeLabel}
              disabled={busy}
              onClick={toggle}
            >
              <X size={17} aria-hidden="true" />
            </Button>
          </div>
        </div>
      )}
    </>
  );
}

type Report = {
  sprint: Sprint;
  total_points: number;
  completed_points: number;
  remaining_points: number;
  total_items: number;
  completed_items: number;
  workload: {
    assignee_id: string | null;
    name: string | null;
    items: number;
    points: number;
    completed: number;
  }[];
  history: { day: string; scope_points: number; remaining_points: number }[];
};
export function SprintReportButton({
  sprint,
  locale,
  revision,
}: {
  sprint: Sprint;
  locale: Locale;
  revision: number;
}) {
  const t = workflowText(locale);
  const [open, setOpen] = useState(false);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    if (open) {
      setError("");
      api<Report>(`/sprints/${sprint.id}/report`)
        .then((data) => {
          if (active) setReport(data);
        })
        .catch((e) => {
          if (active) setError(errorText(e, t));
        });
    }
    return () => {
      active = false;
    };
  }, [open, sprint.id, revision, locale]);
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <BarChart3 size={15} />
        {t("sprintReport")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="report-dialog">
          <DialogHeader>
            <DialogTitle>
              {sprint.name} · {t("sprintReport")}
            </DialogTitle>
            <DialogDescription>{t("reportHint")}</DialogDescription>
          </DialogHeader>
          {error && (
            <p className="workflow-error" role="alert">
              {error}
            </p>
          )}
          {!report ? (
            <p role="status">{t("loading")}</p>
          ) : (
            <div className="report-content">
              <div className="report-summary">
                {[
                  ["scopePoints", report.total_points],
                  ["completedPoints", report.completed_points],
                  ["remainingPoints", report.remaining_points],
                ].map(([label, count]) => (
                  <div key={label}>
                    <small>{t(String(label))}</small>
                    <strong>{count}</strong>
                    <span>{t("points")}</span>
                  </div>
                ))}
              </div>
              <section className="report-section">
                <div className="workflow-actions">
                  <h3>{t("capacity")}</h3>
                  <span>
                    {report.sprint.capacity
                      ? `${report.total_points} / ${report.sprint.capacity}`
                      : t("noCapacity")}
                  </span>
                </div>
                {report.sprint.capacity > 0 && (
                  <>
                    <progress
                      className={
                        report.total_points > report.sprint.capacity
                          ? "is-over-capacity"
                          : ""
                      }
                      aria-label={t("capacity")}
                      value={report.total_points}
                      max={Math.max(
                        report.sprint.capacity,
                        report.total_points,
                      )}
                    />
                    {report.total_points > report.sprint.capacity && (
                      <p className="capacity-warning">{t("overCapacity")}</p>
                    )}
                  </>
                )}
              </section>
              <section className="report-section">
                <h3>{t("workload")}</h3>
                {report.workload.map((r) => (
                  <div className="workload-row" key={r.assignee_id || "none"}>
                    <span>{r.name || t("unassigned")}</span>
                    <progress
                      aria-label={r.name || t("unassigned")}
                      max={Math.max(r.points, 1)}
                      value={r.completed}
                    />
                    <strong>
                      {r.completed} / {r.points}
                    </strong>
                  </div>
                ))}
              </section>
              <section className="report-section">
                <h3>{t("history")}</h3>
                {report.history.map((r) => (
                  <div className="workload-row" key={r.day}>
                    <span>{dateText(r.day, locale)}</span>
                    <progress
                      aria-label={`${dateText(r.day, locale)} ${t("remainingPoints")}`}
                      max={Math.max(r.scope_points, report.total_points, 1)}
                      value={r.remaining_points}
                    />
                    <strong>
                      {r.remaining_points} / {r.scope_points}
                    </strong>
                  </div>
                ))}
                {report.history.length < 2 && (
                  <p className="workflow-note">{t("noHistory")}</p>
                )}
              </section>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

export function ProjectTransfer({
  projectId,
  projectName,
  canImport,
  locale,
  after,
}: {
  projectId: string;
  projectName: string;
  canImport: boolean;
  locale: Locale;
  after: () => Promise<void>;
}) {
  const t = workflowText(locale);
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<{
    name: string;
    content: string;
    format: "json" | "csv";
    count: number;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<{
    tasks: number;
    unassigned: number;
  } | null>(null);
  const fileRequest = useRef(0);
  useEffect(() => {
    fileRequest.current++;
    setOpen(false);
    setFile(null);
    setResult(null);
    setError("");
  }, [projectId]);
  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const request = ++fileRequest.current;
    const input = event.target;
    const chosen = input.files?.[0];
    input.value = "";
    if (!chosen) return;
    setFile(null);
    setResult(null);
    setError("");
    if (chosen.size > 1500000) {
      setError(t("fileTooLarge"));
      return;
    }
    try {
      const content = await chosen.text();
      const format = chosen.name.toLowerCase().endsWith(".csv")
        ? "csv"
        : "json";
      let count: number;
      if (format === "json") {
        const data = JSON.parse(content);
        if (
          data.schema !== "taskorbit-project" ||
          data.version !== 1 ||
          !Array.isArray(data.tasks)
        )
          throw new Error();
        count = data.tasks.length;
      } else {
        const { parseCsv } = await import("../../shared/csv.mjs");
        const rows = parseCsv(content);
        if (
          !rows[0]?.some((h) =>
            ["title", "summary", "name"].includes(h.trim().toLowerCase()),
          )
        )
          throw new Error();
        count = rows.length - 1;
      }
      if (count < 0 || count > 500) throw new Error();
      if (request === fileRequest.current)
        setFile({ name: chosen.name, content, format, count });
    } catch {
      if (request === fileRequest.current) setError(t("invalidFile"));
    }
  }
  async function download() {
    setBusy(true);
    setError("");
    try {
      const data = await api(`/projects/${projectId}/export`);
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = "taskorbit-project.json";
      link.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(errorText(e, t));
    } finally {
      setBusy(false);
    }
  }
  async function importFile() {
    if (!file || busy) return;
    setBusy(true);
    setError("");
    try {
      setResult(await api(`/projects/${projectId}/import`, "POST", file));
      setFile(null);
      await after();
    } catch (e) {
      setError(
        t(
          e instanceof ApiError && e.status === 400
            ? "invalidImport"
            : e instanceof ApiError && e.status === 409
              ? "importConflict"
              : "serverError",
        ),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          setOpen(true);
          setError("");
        }}
      >
        <Upload size={15} />
        {t("transfer")}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(v) => {
          if (!busy) setOpen(v);
        }}
      >
        <DialogContent className="transfer-dialog">
          <DialogHeader>
            <DialogTitle>
              {t("transfer")} · {projectName}
            </DialogTitle>
            <DialogDescription>{t("transferHint")}</DialogDescription>
          </DialogHeader>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => void download()}
          >
            <Download size={16} />
            {t("exportProject")}
          </Button>
          {canImport && (
            <section className="transfer-import">
              <h3>{t("importFile")}</h3>
              <p className="workflow-note">{t("importHint")}</p>
              <p className="workflow-note" dir="auto">
                {t("csvHint")}
              </p>
              <label className="import-picker">
                <Upload size={22} />
                <span>{t("chooseFile")}</span>
                <input
                  aria-label={t("chooseFile")}
                  type="file"
                  accept=".json,.csv,application/json,text/csv"
                  disabled={busy}
                  onChange={(event) => void choose(event)}
                />
              </label>
              {file && (
                <div className="import-preview">
                  <FileJson size={22} />
                  <div>
                    <strong dir="auto">{file.name}</strong>
                    <p>
                      {file.count} {t("task")} · {t("readyToImport")}
                    </p>
                    <small>
                      {t("project")}: {projectName}
                    </small>
                  </div>
                </div>
              )}
              {file && (
                <Button disabled={busy} onClick={() => void importFile()}>
                  {busy && <LoaderCircle size={16} className="entry-spinner" />}
                  {t("importNow")}
                </Button>
              )}
            </section>
          )}
          {result && (
            <p className="workflow-success" role="status">
              {t("importSuccess")} · {result.tasks} {t("importedTasks")}
              {result.unassigned
                ? ` · ${result.unassigned} ${t("unassigned")}`
                : ""}
            </p>
          )}
          {error && (
            <p className="workflow-error" role="alert">
              {error}
            </p>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

export function RecurrenceBadge({
  task,
  locale,
}: {
  task: Task;
  locale: Locale;
}) {
  return task.recurrence && task.recurrence !== "none" ? (
    <span
      className="recurrence-badge"
      title={workflowText(locale)("recurrenceHint")}
    >
      <Repeat2 size={12} />
      {workflowText(locale)(task.recurrence)}
    </span>
  ) : null;
}
