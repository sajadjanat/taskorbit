import { useEffect, useState, type FormEvent } from "react";
import {
  Button,
  ContentSkeleton,
  EmptyState,
  Input,
  Select,
} from "@telefonchy/react";
import { Pin } from "lucide-react";
import { api } from "@/lib/api";
import type { Locale } from "@/lib/i18n";

type WorkItem = {
  id: string;
  title: string;
  number: number;
  status: string;
  priority: string;
  due_date: string | null;
  project_id: string;
  project_name: string;
  identifier: string;
  workspace_id: string;
  workspace_name: string;
  archived: number;
};

const initial = {
  query: "",
  status: "active",
  project: "",
  sort: "due",
  group: "none",
};
type Filters = typeof initial;
type View = { id: string; name: string; pinned: boolean; filters: Filters };

const messages = {
  en: [
    "Saved views",
    "Current view",
    "Pin view",
    "Unpin view",
    "View name",
    "All projects",
    "Open",
    "Due today",
    "Overdue",
    "Closed",
    "Sort",
    "Due date",
    "Recently updated",
    "Priority",
    "Group",
    "Single list",
    "By project",
    "No tasks match this view.",
    "Could not load tasks.",
    "Could not load saved views.",
    "Show more",
  ],
  fa: [
    "نماهای ذخیره‌شده",
    "نمای فعلی",
    "سنجاق نما",
    "برداشتن سنجاق",
    "نام نما",
    "همهٔ پروژه‌ها",
    "باز",
    "سررسید امروز",
    "عقب‌افتاده",
    "بسته",
    "مرتب‌سازی",
    "سررسید",
    "آخرین تغییر",
    "اولویت",
    "گروه‌بندی",
    "یک فهرست",
    "بر اساس پروژه",
    "کاری با این فیلترها پیدا نشد.",
    "دریافت کارها ناموفق بود.",
    "دریافت نماها ناموفق بود.",
    "نمایش بیشتر",
  ],
  ar: [
    "العروض المحفوظة",
    "العرض الحالي",
    "تثبيت العرض",
    "إلغاء التثبيت",
    "اسم العرض",
    "كل المشاريع",
    "مفتوحة",
    "تستحق اليوم",
    "متأخرة",
    "مغلقة",
    "ترتيب",
    "الموعد",
    "الأحدث",
    "الأولوية",
    "تجميع",
    "قائمة واحدة",
    "حسب المشروع",
    "لا توجد مهام مطابقة.",
    "تعذّر تحميل المهام.",
    "تعذّر تحميل العروض.",
    "عرض المزيد",
  ],
  "zh-CN": [
    "已保存视图",
    "当前视图",
    "固定视图",
    "取消固定",
    "视图名称",
    "所有项目",
    "未关闭",
    "今日到期",
    "已逾期",
    "已关闭",
    "排序",
    "截止日期",
    "最近更新",
    "优先级",
    "分组",
    "单列表",
    "按项目",
    "没有符合筛选条件的任务。",
    "无法加载任务。",
    "无法加载视图。",
    "显示更多",
  ],
};

function localDay() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
}

function normalized(value: string) {
  return value
    .toLocaleLowerCase()
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/\u200c/g, " ");
}

export function MyWork({
  locale,
  revision,
  t,
  formatDate,
  onOpen,
}: {
  locale: Locale;
  revision: number;
  t: (key: string) => string;
  formatDate: (date: string | null) => string;
  onOpen: (item: WorkItem) => void;
}) {
  const [
    savedLabel,
    currentLabel,
    pin,
    unpin,
    viewName,
    allProjects,
    open,
    todayLabel,
    overdue,
    closed,
    sort,
    due,
    recent,
    priority,
    group,
    flat,
    byProject,
    empty,
    loadError,
    viewsError,
    more,
  ] = messages[locale];
  const [items, setItems] = useState<WorkItem[]>();
  const [views, setViews] = useState<View[]>();
  const [filters, setFilters] = useState<Filters>(initial);
  const [selected, setSelected] = useState("");
  const [name, setName] = useState<string | null>(null);
  const [limit, setLimit] = useState(50);
  const [taskError, setTaskError] = useState(false);
  const [viewError, setViewError] = useState(false);
  const [mutationError, setMutationError] = useState("");
  const [retry, setRetry] = useState(0);
  const [retryViews, setRetryViews] = useState(0);
  const [busy, setBusy] = useState(false);
  const direction = locale === "fa" || locale === "ar" ? "RTL" : "LTR";

  useEffect(() => {
    let active = true;
    setTaskError(false);
    api<WorkItem[]>("/me/work")
      .then((value) => {
        if (active) setItems(value);
      })
      .catch(() => {
        if (active) {
          setTaskError(true);
          setItems(undefined);
        }
      });
    return () => {
      active = false;
    };
  }, [revision, retry]);

  useEffect(() => {
    let active = true;
    setViewError(false);
    api<View[]>("/me/work-views")
      .then((value) => {
        if (active) setViews(value);
      })
      .catch(() => {
        if (active) setViewError(true);
      });
    return () => {
      active = false;
    };
  }, [retryViews]);

  const selectedView = views?.find((view) => view.id === selected);
  const pinned = views?.filter((view) => view.pinned) ?? [];
  function applyView(id: string) {
    const view = views?.find((entry) => entry.id === id);
    setSelected(id);
    setFilters(view?.filters ?? initial);
    setLimit(50);
  }
  function change(key: keyof Filters, value: string) {
    setSelected("");
    setLimit(50);
    setFilters((state) => ({ ...state, [key]: value }));
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || !name?.trim()) return;
    setBusy(true);
    setMutationError("");
    try {
      const saved = await api<{ id: string; views: View[] }>(
        "/me/work-views",
        "POST",
        { name, filters },
      );
      setViews(saved.views);
      setSelected(saved.id);
      setName(null);
    } catch (error) {
      setMutationError(error instanceof Error ? error.message : viewsError);
    } finally {
      setBusy(false);
    }
  }
  async function togglePin() {
    if (!selectedView || busy) return;
    setBusy(true);
    setMutationError("");
    try {
      setViews(
        await api<View[]>(`/me/work-views/${selectedView.id}`, "PATCH", {
          pinned: !selectedView.pinned,
        }),
      );
    } catch (error) {
      setMutationError(error instanceof Error ? error.message : viewsError);
    } finally {
      setBusy(false);
    }
  }
  const projects = new Map(
    (items ?? []).map((item) => [item.project_id, item]),
  );
  const query = normalized(filters.query.trim());
  const today = localDay();
  const priorities = ["urgent", "high", "medium", "low", "none"];
  const matching = (items ?? []).filter((item) => {
    const isClosed = ["done", "cancelled"].includes(item.status);
    if (filters.project && filters.project !== item.project_id) return false;
    if (
      query &&
      !normalized(
        `${item.identifier}-${item.number} ${item.title} ${item.project_name}`,
      ).includes(query)
    )
      return false;
    switch (filters.status) {
      case "all":
        return true;
      case "closed":
        return isClosed;
      case "active":
        return !isClosed && !item.archived;
      case "today":
        return !isClosed && !item.archived && item.due_date === today;
      case "overdue":
        return (
          !isClosed &&
          !item.archived &&
          !!item.due_date &&
          item.due_date < today
        );
      default:
        return !item.archived && item.status === filters.status;
    }
  });
  if (filters.sort === "due")
    matching.sort((a, b) =>
      (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999"),
    );
  if (filters.sort === "priority")
    matching.sort(
      (a, b) => priorities.indexOf(a.priority) - priorities.indexOf(b.priority),
    );
  const groups = new Map<string, WorkItem[]>();
  for (const item of matching.slice(0, limit)) {
    const key = filters.group === "project" ? item.project_id : "";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(item);
  }
  return (
    <div className="my-work">
      <div className="my-work-views">
        <Select
          direction={direction}
          label={savedLabel}
          value={selected}
          disabled={!views || busy}
          onChange={(event) => applyView(event.currentTarget.value)}
        >
          <option value="">{currentLabel}</option>
          {views?.map((view) => (
            <option key={view.id} value={view.id}>
              {view.name}
            </option>
          ))}
        </Select>
        <div className="my-work-actions">
          <Button
            size="sm"
            disabled={!views || busy}
            onClick={() => setName("")}
          >
            {t("viewSave")}
          </Button>
          {selectedView && (
            <Button
              size="sm"
              variant="Secondary"
              disabled={busy}
              aria-pressed={selectedView.pinned}
              onClick={() => void togglePin()}
            >
              <Pin size={14} aria-hidden="true" />{" "}
              {selectedView.pinned ? unpin : pin}
            </Button>
          )}
        </div>
      </div>
      <div className="my-work-pins">
        <Button size="sm" variant="Secondary" onClick={() => applyView("")}>
          {allProjects}
        </Button>
        {pinned.map((view) => (
          <Button
            key={view.id}
            variant="Secondary"
            size="sm"
            aria-pressed={selected === view.id}
            onClick={() => applyView(view.id)}
          >
            <Pin size={13} aria-hidden="true" /> <bdi>{view.name}</bdi>
          </Button>
        ))}
      </div>
      {viewError && (
        <p role="alert">
          {viewsError}{" "}
          <Button size="sm" onClick={() => setRetryViews(retryViews + 1)}>
            {t("refresh")}
          </Button>
        </p>
      )}
      {name !== null && (
        <form className="my-work-views" onSubmit={save}>
          <Input
            autoFocus
            direction={direction}
            label={viewName}
            value={name}
            maxLength={60}
            disabled={busy}
            onChange={(event) => setName(event.currentTarget.value)}
          />
          <div className="my-work-actions">
            <Button size="sm" type="submit" disabled={busy || !name.trim()}>
              {t("save")}
            </Button>
            <Button
              size="sm"
              variant="Secondary"
              disabled={busy}
              onClick={() => setName(null)}
            >
              {t("cancel")}
            </Button>
          </div>
        </form>
      )}
      {mutationError && <p role="alert">{mutationError}</p>}
      <div className="my-work-filters">
        <Input
          direction={direction}
          label={t("search")}
          value={filters.query}
          maxLength={200}
          onChange={(event) => change("query", event.currentTarget.value)}
        />
        <Select
          direction={direction}
          label={t("status")}
          value={filters.status}
          onChange={(event) => change("status", event.currentTarget.value)}
        >
          {Object.entries({
            active: open,
            all: t("all"),
            today: todayLabel,
            overdue,
            doing: t("doing"),
            review: t("review"),
            closed,
          }).map(([key, text]) => (
            <option key={key} value={key}>
              {text}
            </option>
          ))}
        </Select>
        <details className="my-work-advanced">
          <summary>{t("filters")}</summary>
          <div className="my-work-advanced-fields">
            <Select
              direction={direction}
              label={t("projects")}
              value={filters.project}
              onChange={(event) => change("project", event.currentTarget.value)}
            >
              <option value="">{allProjects}</option>
              {filters.project && !projects.has(filters.project) && (
                <option value={filters.project}>—</option>
              )}
              {Array.from(projects.values(), (item) => (
                <option key={item.project_id} value={item.project_id}>
                  {item.project_name} · {item.workspace_name}
                </option>
              ))}
            </Select>
            <Select
              direction={direction}
              label={sort}
              value={filters.sort}
              onChange={(event) => change("sort", event.currentTarget.value)}
            >
              <option value="due">{due}</option>
              <option value="recent">{recent}</option>
              <option value="priority">{priority}</option>
            </Select>
            <Select
              direction={direction}
              label={group}
              value={filters.group}
              onChange={(event) => change("group", event.currentTarget.value)}
            >
              <option value="none">{flat}</option>
              <option value="project">{byProject}</option>
            </Select>
          </div>
        </details>
      </div>
      <div className="my-work-results" aria-busy={!items && !taskError}>
        {taskError ? (
          <p role="alert">
            {loadError}{" "}
            <Button size="sm" onClick={() => setRetry(retry + 1)}>
              {t("refresh")}
            </Button>
          </p>
        ) : !items ? (
          <ContentSkeleton variant="text" rows={4} label={t("loading")} />
        ) : !matching.length ? (
          <EmptyState className="empty" title={empty} size="sm" />
        ) : (
          Array.from(groups, ([key, rows]) => (
            <section key={key}>
              {key && (
                <h2>
                  {rows[0].project_name} · {rows[0].workspace_name}
                </h2>
              )}
              <ul>
                {rows.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className="work-row my-work-row"
                      onClick={() => onOpen(item)}
                    >
                      <span className="my-work-row-name">
                        <bdi>
                          {item.identifier}-{item.number}
                        </bdi>
                        <strong dir="auto">{item.title}</strong>
                      </span>
                      <span className="my-work-project" dir="auto">
                        {item.project_name}
                      </span>
                      <span className="my-work-meta">
                        <span>
                          <i className={`row-dot dot-${item.status}`} />
                          {t(item.status)}
                        </span>
                        {item.due_date && (
                          <time dateTime={item.due_date}>
                            {formatDate(item.due_date)}
                          </time>
                        )}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}
        {matching.length > limit && (
          <Button
            variant="Secondary"
            size="sm"
            onClick={() => setLimit(limit + 50)}
          >
            {more}
          </Button>
        )}
      </div>
    </div>
  );
}
