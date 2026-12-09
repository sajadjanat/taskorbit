import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { isTauri, invoke } from "@tauri-apps/api/core";
import { Direction } from "radix-ui";
import { version as appVersion } from "../package.json";
import { Updates, WebUpdateNotice } from "./components/updates";
import { EntryShell } from "./components/entry-shell";
import { BoardViewport } from "./components/board-viewport";
import { TaskPage } from "./components/task-page";
import { TaskEditorAttachments, uploadTaskAttachment } from "./components/task-editor-attachments";
import { TaskDatePicker } from "./components/task-date-picker";
import {
  TaskLabelBadge,
  TaskLabelsEditor,
  taskLabelTitle,
} from "./components/task-labels-editor";
import { PasswordRecovery } from "./components/password-recovery";
import {
  Inbox,
  BulkActions,
  SprintReportButton,
  ProjectTransfer,
  RecurrenceBadge,
} from "./components/workflow-tools";
import { GlobalSearch, type SearchResult } from "./components/global-search";
import { workflowMessages } from "./lib/workflow-i18n";
import { collaborationMessages } from "./lib/collaboration-i18n";
import { McpIntegrations } from "./components/mcp-integrations";
import { useRealtime, type LiveChange } from "./lib/realtime";
import {
  LayoutDashboard,
  Layers,
  CheckCheck,
  Orbit,
  BookOpen,
  Users,
  Settings,
  Shield,
  Plus,
  Search,
  LayoutGrid,
  List,
  CalendarDays,
  Menu,
  X,
  LogOut,
  Sun,
  Moon,
  ArrowUpRight,
  ChevronRight,
  Check,
  MoreHorizontal,
  RefreshCw,
  MessageSquare,
  ArrowRight,
  Filter,
  Download,
  Clock,
  Activity as ActivityIcon,
  Archive,
  Trash2,
  Eye,
  EyeOff,
  LoaderCircle,
  LockKeyhole,
  UserPlus,
  Camera,
  Pin,
  PinOff,
  Circle,
  CircleDot,
  CircleCheck,
  CircleX,
  ChevronDown,
  FileText,
  Flag,
  ListTodo,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Button as KitButton, EmptyState } from "@telefonchy/react";
import { DocumentEditor, DocumentMarkdown } from "./components/document-editor";
import { WorkspaceSettings } from "./components/workspace-settings";
import { MyWork } from "./components/my-work";
import { TaskDescription } from "./components/task-description";
import { taskChecklist } from "./lib/task-checklist";
import { workspaceCopy } from "./lib/workspace-copy";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from "@/components/ui/alert-dialog";
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { TaskExtras } from "@/components/task-extras";
import {
  messages,
  localeNames,
  resolveLocale,
  localeDirection,
  type Locale,
  type MessageKey,
} from "./lib/i18n";
import { formatDisplayDate, parseDisplayDate } from "./lib/display-date";
import {
  api,
  ApiError,
  type User,
  type Workspace,
  type Project,
  type Task,
  type Sprint,
  type Module,
  type Page,
  type View,
  type Activity,
  type Comment,
  type Filters,
} from "./lib/api";

type Section =
  | "overview"
  | "myWork"
  | "tasks"
  | "sprints"
  | "modules"
  | "pages"
  | "activity"
  | "members"
  | "admin"
  | "settings";
type Editor = {
  kind:
    | "task"
    | "project"
    | "sprint"
    | "module"
    | "page"
    | "user"
    | "teamUser"
    | "workspace"
    | "view"
    | "password"
    | "member";
  data: Record<string, unknown>;
  isNew: boolean;
  files?: File[];
};
type Option = { id: string; name: string; icon?: LucideIcon };
type EditorField = {
  key: string;
  type?: string;
  required?: boolean;
  wide?: boolean;
  nullable?: boolean;
  options?: Option[];
};
const statuses = ["backlog", "todo", "doing", "review", "done", "cancelled"],
  priorities = ["urgent", "high", "medium", "low", "none"];
const statusIcons: Record<string, LucideIcon> = {
  backlog: Circle,
  todo: ListTodo,
  doing: Clock,
  review: Eye,
  done: CircleCheck,
  cancelled: CircleX,
};
const taskFieldIcons: Record<string, LucideIcon> = {
  description: FileText,
  status: CircleDot,
  priority: Flag,
  assignee_id: UserRound,
  due_date: CalendarDays,
  sprint_id: Orbit,
  module_id: Layers,
  parent_id: ListTodo,
  recurrence: RefreshCw,
  estimate: Clock,
  labels: Filter,
};
const blankFilters: Filters = {
  q: "",
  status: "",
  priority: "",
  assignee_id: "",
  sprint_id: "",
};
const today = () => new Date().toISOString().slice(0, 10);
const isLocalClient = () =>
  isTauri() &&
  (location.protocol === "tauri:" ||
    location.hostname === "tauri.localhost" ||
    (["localhost", "127.0.0.1"].includes(location.hostname) &&
      location.port === "5173"));
const blankTask = {
  title: "",
  description: "",
  status: "todo",
  priority: "medium",
  assignee_id: null,
  sprint_id: null,
  module_id: null,
  parent_id: null,
  labels: [],
  label_colors: {},
  due_date: null,
  estimate: 0,
  recurrence: "none",
};
function Picker({
  value,
  onChange,
  options,
  label,
  empty,
  emptyIcon: EmptyIcon,
}: {
  value: string;
  onChange: (v: string) => void;
  options: Option[];
  label: string;
  empty?: string;
  emptyIcon?: LucideIcon;
}) {
  return (
    <Select
      value={value || "__none"}
      onValueChange={(v) => onChange(v === "__none" ? "" : v)}
    >
      <SelectTrigger aria-label={label} className="w-full">
        <SelectValue placeholder={label} />
      </SelectTrigger>
      <SelectContent>
        {empty && (
          <SelectItem value="__none">
            {EmptyIcon && <EmptyIcon aria-hidden="true" />}
            {empty}
          </SelectItem>
        )}
        {options.map(({ id, name, icon: Icon }) => (
          <SelectItem key={id} value={id}>
            {Icon && <Icon aria-hidden="true" />}
            {name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
function Logo() {
  return (
    <div className="brand">
      <img
        className="brand-light"
        src="/wordmark-light.png"
        alt="TaskOrbit"
        onError={(e) => {
          e.currentTarget.onerror = null;
          e.currentTarget.src = "/icon.png";
        }}
      />
      <img className="brand-dark" src="/wordmark-dark.png" alt="TaskOrbit" />
    </div>
  );
}
const localeFlags: Record<Locale, string> = {
  en: "🇬🇧",
  fa: "🇮🇷",
  ar: "🇸🇦",
  "zh-CN": "🇨🇳",
};

function SidebarRow({
  name,
  actionsLabel,
  description,
  active,
  icon,
  end,
  onOpen,
  children,
}: {
  name: string;
  actionsLabel: string;
  description?: string;
  active?: boolean;
  icon: ReactNode;
  end?: ReactNode;
  onOpen: () => void;
  children: ReactNode;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <div
      className={`sidebar-row${active ? " active" : ""}`}
      onContextMenu={(event) => {
        event.preventDefault();
        setMenuOpen(true);
      }}
      onKeyDown={(event) => {
        if (
          event.key === "ContextMenu" ||
          (event.shiftKey && event.key === "F10")
        ) {
          event.preventDefault();
          setMenuOpen(true);
        }
      }}
    >
      <button
        type="button"
        className="sidebar-row-link"
        onClick={onOpen}
        aria-current={active ? "true" : undefined}
        aria-description={description}
        title={name}
      >
        {icon}
        <span className="sidebar-row-name">{name}</span>
        {end && (
          <span className="sidebar-row-icons" aria-hidden="true">
            {end}
          </span>
        )}
      </button>
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen} modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="sidebar-row-options"
            title={actionsLabel}
            aria-label={actionsLabel}
          >
            <Settings size={15} aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="sidebar-row-menu">
          {children}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
function Avatar({
  person,
  className = "",
}: {
  person?: Pick<User, "id" | "name" | "photo_revision">;
  className?: string;
}) {
  return (
    <span
      className={`avatar ${className}`}
      aria-hidden="true"
      title={person?.name}
    >
      {person?.name.slice(0, 1) || "–"}
      {person?.photo_revision && (
        <img
          alt=""
          src={`/api/users/${person.id}/photo?v=${person.photo_revision}`}
          onError={(event) => {
            event.currentTarget.hidden = true;
          }}
          key={person.photo_revision}
        />
      )}
    </span>
  );
}

async function prepareProfilePhoto(file: File): Promise<Blob> {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type))
    throw new Error("photoInvalid");
  const image = await createImageBitmap(file).catch(() => {
    throw new Error("photoInvalid");
  });
  try {
    const scale = Math.min(1, 512 / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("photoInvalid");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("photoInvalid"))),
        "image/webp",
        0.88,
      ),
    );
  } finally {
    image.close();
  }
}

export default function App() {
  const [locale, setLocale] = useState<Locale>(() =>
    resolveLocale(localStorage.getItem("taskorbit.locale")),
  );
  return (
    <Direction.Provider dir={localeDirection(locale)}>
      <AppContent locale={locale} setLocale={setLocale} />
    </Direction.Provider>
  );
}
function AppContent({
  locale,
  setLocale,
}: {
  locale: Locale;
  setLocale: (locale: Locale) => void;
}) {
  const [dark, setDark] = useState(() => {
    const saved = localStorage.getItem("taskorbit.theme");
    return saved
      ? saved === "dark"
      : matchMedia("(prefers-color-scheme: dark)").matches;
  });
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [compact, setCompact] = useState(
    () => matchMedia("(max-width: 760px)").matches,
  );
  const copy = workspaceCopy(locale);
  const [allTaskFields, setAllTaskFields] = useState(false);
  const [restoredDraft, setRestoredDraft] = useState(false);
  const taskDrafts = useRef(new Map<string, Record<string, unknown>>());
  const taskDraftKey = useRef("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [mobileStatus, setMobileStatus] = useState("todo");
  const sidebarRef = useRef<HTMLElement>(null);
  const sidebarCloseRef = useRef<HTMLButtonElement>(null);
  const drawerOpenerRef = useRef<HTMLElement | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [pendingTask, setPendingTask] = useState("");
  const [pendingResource, setPendingResource] = useState("");
  const [resetToken] = useState(
    () => new URLSearchParams(location.search).get("reset") || "",
  );
  const [recovery, setRecovery] = useState(() =>
    resetToken ? "reset" : "none",
  );
  const t = useCallback(
    (key: string): string =>
      messages[locale][key as MessageKey] ||
      workflowMessages[locale][key] ||
      collaborationMessages[locale][key] ||
      key,
    [locale],
  );
  const [user, setUser] = useState<User | null>(null),
    [setup, setSetup] = useState(false),
    [ready, setReady] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]),
    [wid, setWid] = useState(""),
    [projects, setProjects] = useState<Project[]>([]),
    [pid, setPid] = useState("");
  const [pinned, setPinned] = useState<{ key: string; ids: string[] }>({
    key: "",
    ids: [],
  });
  const pinKey = user && wid ? `taskorbit.sidebar-pins.${user.id}.${wid}` : "";
  const pins = pinned.key === pinKey ? pinned.ids : [];
  useEffect(() => {
    let ids: string[] = [];
    if (pinKey) {
      try {
        const saved: unknown = JSON.parse(localStorage.getItem(pinKey) || "[]");
        if (Array.isArray(saved))
          ids = saved.filter((value) => typeof value === "string");
      } catch {
        // Navigation remains usable if browser storage is unavailable.
      }
    }
    setPinned({ key: pinKey, ids });
  }, [pinKey]);
  function togglePin(id: string) {
    if (!pinKey) return;
    const ids = pins.includes(id)
      ? pins.filter((item) => item !== id)
      : [...pins, id];
    setPinned({ key: pinKey, ids });
    try {
      localStorage.setItem(pinKey, JSON.stringify(ids));
    } catch {}
  }
  const pinOrder = (a: { id: string }, b: { id: string }) =>
    Number(pins.includes(b.id)) - Number(pins.includes(a.id));
  const [tasks, setTasks] = useState<Task[]>([]),
    [sprints, setSprints] = useState<Sprint[]>([]),
    [modules, setModules] = useState<Module[]>([]),
    [pages, setPages] = useState<Page[]>([]),
    [views, setViews] = useState<View[]>([]),
    [activities, setActivities] = useState<Activity[]>([]),
    [members, setMembers] = useState<User[]>([]),
    [users, setUsers] = useState<User[]>([]);
  const [section, setSection] = useState<Section>(() =>
      new URLSearchParams(location.search).get("view") === "my-work"
        ? "myWork"
        : "overview",
    ),
    [mode, setMode] = useState<"board" | "list" | "timeline">("board"),
    [filters, setFilters] = useState<Filters>(blankFilters),
    [mobile, setMobile] = useState(false),
    [editor, setEditor] = useState<Editor | null>(null),
    [deletion, setDeletion] = useState<{
      url: string;
      after?: () => void;
    } | null>(null),
    [detail, setDetail] = useState<Task | null>(null),
    [comments, setComments] = useState<Comment[]>([]),
    [comment, setComment] = useState("");
  const [bulkSelection, setBulkSelection] = useState<Map<
    string,
    number
  > | null>(null);
  const [taskTitleInvalid, setTaskTitleInvalid] = useState(false);
  useEffect(() => {
    if (!editor) setTaskTitleInvalid(false);
  }, [editor]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [serverUrl, setServerUrl] = useState(
      localStorage.getItem("taskorbit.server") || "",
    ),
    [connection] = useState(isLocalClient()),
    [rememberedServer, setRememberedServer] = useState(""),
    [authForm, setAuthForm] = useState({
      name: "",
      email: "",
      password: "",
      workspace: "",
    });
  useEffect(() => {
    let active = true;
    if (connection) {
      invoke<string>("saved_server")
        .then(async (saved) => {
          if (!active) return;
          setServerUrl(saved);
          setRememberedServer(saved);
          const firstEntry = await invoke<boolean>("should_resume");
          if (!active) return;
          if (
            saved &&
            firstEntry &&
            new URLSearchParams(location.search).get("settings") !== "1"
          ) {
            setBusy(true);
            try {
              await invoke("resume_server");
            } catch (error) {
              if (active)
                showError(typeof error === "string" ? new Error(error) : error);
            } finally {
              if (active) setBusy(false);
            }
          }
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [connection]);
  const searchRef = useRef<HTMLInputElement>(null);
  const selection = useRef({ wid, pid, detailId: detail?.id });
  selection.current = { wid, pid, detailId: detail?.id };
  const projectRequest = useRef(0),
    workspaceRequest = useRef(0);
  const projectVersions = useRef<Record<string, number>>({});
  const [liveRevision, setLiveRevision] = useState(0);
  const project = projects.find((p) => p.id === pid),
    workspace = workspaces.find((w) => w.id === wid),
    canManage = !!user?.admin || workspace?.role === "admin",
    canWrite =
      !!user?.admin ||
      workspace?.role === "admin" ||
      workspace?.role === "member";
  const writable = canWrite && !project?.archived;
  const assignableMembers = members.filter(
    (member) =>
      member.active &&
      (!project?.restricted ||
        member.role === "admin" ||
        project.member_ids.includes(member.id)),
  );
  useEffect(() => {
    setBulkSelection(null);
  }, [pid, section, filters, writable]);

  function toggleTaskSelection(task: Task) {
    if (bulkBusy) return;
    setBulkSelection((current) => {
      if (!current) return current;
      const selected = new Map(current);
      if (selected.has(task.id)) selected.delete(task.id);
      else if (selected.size < 100) selected.set(task.id, task.version);
      return selected;
    });
  }
  useEffect(() => {
    const query = matchMedia("(max-width: 760px)");
    const update = () => {
      setCompact(query.matches);
      if (!query.matches) setMobile(false);
    };
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    if (filters.status) setMobileStatus(filters.status);
  }, [filters.status]);
  useEffect(() => {
    if (!compact || !mobile) return;
    const previous =
      drawerOpenerRef.current || (document.activeElement as HTMLElement | null);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    sidebarCloseRef.current?.focus();
    return () => {
      document.body.style.overflow = overflow;
      previous?.focus();
    };
  }, [compact, mobile]);
  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = localeDirection(locale);
    document.title = `TaskOrbit | ${t("projects")} · ${t("tasks")}`;
    localStorage.setItem("taskorbit.locale", locale);
  }, [locale]);
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    localStorage.setItem("taskorbit.theme", dark ? "dark" : "light");
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", dark ? "#171615" : "#f6f4f0");
  }, [dark]);
  function showError(e: unknown) {
    if (e instanceof ApiError) {
      if (e.status === 401 && user) {
        setUser(null);
        setError(t("sessionExpired"));
      } else if (e.message === "Invalid email or password")
        setError(t("invalidCredentials"));
      else if (e.message === "Origin not allowed") setError(t("originError"));
      else if (
        e.message ===
        "Account already exists. Add the existing account by email."
      )
        setError(t("accountExists"));
      else if (e.message === "Recurring tasks need a due date")
        setError(t("recurrenceHint"));
      else if (e.message === "Only the parent task creator can add subtasks")
        setError(t("creatorOnlySubtasks"));
      else
        setError(
          e.status === 0
            ? t("networkError")
            : e.status === 409
              ? t("conflict")
              : locale === "en"
                ? e.message
                : t("saveError") + " (" + e.message + ")",
        );
    } else setError(e instanceof Error ? t(e.message) : t("error"));
  }
  const loadWorkspaces = useCallback(async () => {
    const ws = await api<Workspace[]>("/workspaces");
    setWorkspaces(ws);
    setWid((old) => (ws.some((w) => w.id === old) ? old : ws[0]?.id || ""));
  }, []);
  const loadProject = useCallback(
    async (resources?: Set<string>) => {
      if (selection.current.pid !== pid) return;
      const sequence = ++projectRequest.current;
      for (const resource of [
        "tasks",
        "sprints",
        "modules",
        "pages",
        "views",
        "activity",
      ]) {
        if (!resources || resources.has(resource) || resource === "activity")
          projectVersions.current[resource] = sequence;
      }
      if (!pid) {
        setTasks([]);
        setSprints([]);
        setModules([]);
        setPages([]);
        setViews([]);
        setActivities([]);
        return;
      }
      const [ts, ss, ms, ps, vs, as] = await Promise.all([
        !resources || resources.has("tasks")
          ? api<Task[]>(`/projects/${pid}/tasks`)
          : null,
        !resources || resources.has("sprints")
          ? api<Sprint[]>(`/projects/${pid}/sprints`)
          : null,
        !resources || resources.has("modules")
          ? api<Module[]>(`/projects/${pid}/modules`)
          : null,
        !resources || resources.has("pages")
          ? api<Page[]>(`/projects/${pid}/pages`)
          : null,
        !resources || resources.has("views")
          ? api<View[]>(`/projects/${pid}/views`)
          : null,
        api<Activity[]>(`/projects/${pid}/activity`),
      ]);
      if (selection.current.pid !== pid) return;
      if (ts && projectVersions.current.tasks === sequence) setTasks(ts);
      if (ss && projectVersions.current.sprints === sequence) setSprints(ss);
      if (ms && projectVersions.current.modules === sequence) setModules(ms);
      if (ps && projectVersions.current.pages === sequence) setPages(ps);
      if (vs && projectVersions.current.views === sequence) setViews(vs);
      if (projectVersions.current.activity === sequence) setActivities(as);
      if (ts && projectVersions.current.tasks === sequence)
        setDetail((old) =>
          old ? ts.find((task) => task.id === old.id) || null : null,
        );
    },
    [pid],
  );
  const loadWorkspace = useCallback(async () => {
    if (selection.current.wid !== wid) return;
    const sequence = ++workspaceRequest.current;
    if (!wid) {
      setProjects([]);
      setMembers([]);
      return;
    }
    const [ps, ms] = await Promise.all([
      api<Project[]>(`/workspaces/${wid}/projects`),
      api<User[]>(`/workspaces/${wid}/members`),
    ]);
    if (sequence !== workspaceRequest.current || selection.current.wid !== wid)
      return;
    setProjects(ps);
    setMembers(ms);
    if (
      selection.current.pid &&
      !ps.some((p) => p.id === selection.current.pid)
    ) {
      setTasks([]);
      setSprints([]);
      setModules([]);
      setPages([]);
      setViews([]);
      setActivities([]);
      setDetail(null);
      setEditor(null);
      setDeletion(null);
    }
    setPid((old) =>
      ps.some((p) => p.id === old)
        ? old
        : ps.find((p) => !p.archived)?.id || ps[0]?.id || "",
    );
    return ps;
  }, [wid]);
  useEffect(() => {
    if (connection) {
      setReady(true);
      return;
    }
    let active = true;
    (async () => {
      try {
        const s = await api<{ required: boolean }>("/setup");
        if (!active) return;
        setSetup(s.required);
        if (!s.required) {
          try {
            setUser(await api<User>("/me"));
          } catch (e) {
            if (!(e instanceof ApiError) || e.status !== 401) throw e;
          }
        }
      } catch (e) {
        if (active) showError(e);
      } finally {
        if (active) setReady(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [connection]);
  useEffect(() => {
    if (user) loadWorkspaces().catch(showError);
  }, [user?.id, loadWorkspaces]);
  useEffect(() => {
    if (user) loadWorkspace().catch(showError);
    setFilters(blankFilters);
  }, [wid, user?.id, loadWorkspace]);
  useEffect(() => {
    if (user) loadProject().catch(showError);
    setDetail(null);
    setFilters(blankFilters);
  }, [pid, user?.id, loadProject]);
  async function refreshLive(changes: LiveChange[] | null) {
    setLiveRevision((v) => v + 1);
    const access =
      !changes ||
      changes.some(
        (change) => change.kind === "access" || change.kind === "workspace",
      );
    if (access) {
      const me = await api<User>("/me");
      setUser(me);
      const ws = await api<Workspace[]>("/workspaces");
      setWorkspaces(ws);
      if (!ws.some((w) => w.id === selection.current.wid)) {
        setWid(ws[0]?.id || "");
        setPid("");
        setProjects([]);
        setMembers([]);
        setTasks([]);
        setSprints([]);
        setModules([]);
        setPages([]);
        setViews([]);
        setActivities([]);
        setDetail(null);
        setEditor(null);
        setDeletion(null);
        setUsers([]);
        return;
      }
      if (me.admin && (section === "admin" || section === "members"))
        setUsers(await api<User[]>("/admin/users"));
      else if (!me.admin) setUsers([]);
    }
    if (
      access ||
      changes?.some(
        (change) =>
          change.workspace_id === wid && change.resource === "projects",
      )
    ) {
      const visibleProjects = await loadWorkspace();
      if (pid && visibleProjects && !visibleProjects.some((p) => p.id === pid))
        return;
    }
    if (
      access ||
      changes?.some(
        (change) =>
          change.project_id === pid ||
          (change.kind === "workspace" && change.workspace_id === wid),
      )
    ) {
      const relevant =
        changes?.filter((change) => change.project_id === pid) || [];
      const partial =
        !access &&
        relevant.every(
          (change) => change.resource && change.resource !== "projects",
        );
      const resources = new Set(relevant.map((change) => change.resource!));
      // Removing a module/sprint also clears task references through SQLite foreign keys.
      if (resources.has("modules") || resources.has("sprints"))
        resources.add("tasks");
      await loadProject(partial ? resources : undefined);
      const id = selection.current.detailId;
      if (
        id &&
        (access ||
          relevant.some(
            (change) =>
              change.resource === "comments" || change.resource === "tasks",
          ))
      ) {
        const updated = await api<Comment[]>(`/tasks/${id}/comments`).catch(
          (e) => {
            if (e instanceof ApiError && e.status === 404) return [];
            throw e;
          },
        );
        if (selection.current.detailId === id) setComments(updated);
      }
    }
  }
  useRealtime(!!user && !connection, refreshLive, async () => {
    try {
      await api<User>("/me");
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setUser(null);
        setDetail(null);
        setEditor(null);
        setError(t("sessionExpired"));
      }
    }
  });
  useEffect(() => {
    if (user?.admin && (section === "admin" || section === "members"))
      api<User[]>("/admin/users").then(setUsers).catch(showError);
  }, [section, user?.admin]);
  useEffect(() => {
    if (!detail) {
      setComments([]);
      return;
    }
    api<Comment[]>(`/tasks/${detail.id}/comments`)
      .then(setComments)
      .catch(showError);
    setComment("");
  }, [detail?.id]);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (
        user &&
        !editor &&
        !detail &&
        (e.metaKey || e.ctrlKey) &&
        !e.altKey &&
        !e.shiftKey &&
        !e.repeat &&
        !e.defaultPrevented &&
        !e.isComposing &&
        (e.code === "KeyK" ||
          e.key.toLowerCase() === "k" ||
          ((!e.code || e.code === "Unidentified") && e.key === "ن"))
      ) {
        e.preventDefault();
        setSearchOpen((v) => !v);
      }
      if (
        e.key === "n" &&
        !document.querySelector('[role="dialog"]') &&
        !(
          e.target instanceof HTMLInputElement ||
          e.target instanceof HTMLTextAreaElement
        ) &&
        !editor &&
        !detail &&
        writable &&
        pid
      ) {
        setEditor({ kind: "task", isNew: true, data: { ...blankTask } });
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [editor, detail, writable, pid, user?.id]);
  useEffect(() => {
    if (!pendingTask) return;
    const found = tasks.find(
      (item) => item.id === pendingTask && item.project_id === pid,
    );
    if (found) {
      setDetail(found);
      setPendingTask("");
    }
  }, [tasks, pendingTask, pid]);
  useEffect(() => {
    if (!pendingResource) return;
    const node = document.getElementById(`resource-${pendingResource}`);
    if (node) {
      node.scrollIntoView({ block: "center" });
      node.focus({ preventScroll: true });
      setPendingResource("");
    }
  }, [pendingResource, pages, sprints, section]);
  function navigateResult(result: SearchResult, keepMyWork = false) {
    setError("");
    setDetail(null);
    setEditor(null);
    setWid(result.workspace_id);
    setPid(result.project_id);
    setMobile(false);
    if (!keepMyWork)
      setSection(
        result.kind === "sprint"
          ? "sprints"
          : result.kind === "page"
            ? "pages"
            : result.kind === "project"
              ? "overview"
              : "tasks",
      );
    setPendingTask(result.kind === "task" ? result.id : "");
    setPendingResource(
      ["page", "sprint"].includes(result.kind) ? result.id : "",
    );
  }
  async function refresh() {
    setBusy(true);
    try {
      await loadWorkspace();
      await loadProject();
      if (user?.admin) setUsers(await api<User[]>("/admin/users"));
      setError("");
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  }
  async function signIn(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      setUser(await api<User>(setup ? "/setup" : "/login", "POST", authForm));
      setAuthForm((form) => ({ ...form, password: "" }));
      setPasswordVisible(false);
      setSetup(false);
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  }
  async function signOut() {
    try {
      await api("/logout", "POST");
      setAuthForm((form) => ({ ...form, password: "" }));
      setPasswordVisible(false);
      setUser(null);
      setSearchOpen(false);
      setPendingTask("");
      setPendingResource("");
      setDetail(null);
      setEditor(null);
      setTasks([]);
      setProjects([]);
      setWorkspaces([]);
      setWid("");
      setPid("");
    } catch (e) {
      showError(e);
    }
  }
  const optionList = (values: string[]) =>
    values.map((id) => ({ id, name: t(id) }));
  const peopleById = useMemo(() => new Map(members.map((member) => [member.id, member])), [members]);
  const taskPeople = (task: Task) =>
    task.assignee_ids
      .map((id) => peopleById.get(id) || (user?.id === id ? user : undefined))
      .filter((member): member is User => !!member);
  const peopleFormatter = useMemo(() => new Intl.ListFormat(locale), [locale]);
  const checklistCount = useMemo(() => new Intl.NumberFormat(locale), [locale]);
  const taskAssignees = (task: Task) => peopleFormatter.format(taskPeople(task).map((person) => person.name));
  async function changePhoto(file?: File) {
    setBusy(true);
    setError("");
    try {
      const { photo_revision } = file
        ? await api<Pick<User, "photo_revision">>(
            "/me/photo",
            "PUT",
            await prepareProfilePhoto(file),
          )
        : await api<Pick<User, "photo_revision">>("/me/photo", "DELETE");
      setUser((previous) =>
        previous ? { ...previous, photo_revision } : previous,
      );
      await loadWorkspace();
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  }
  async function joinTask(task: Task) {
    setBusy(true);
    setError("");
    try {
      const joined = await api<Task>(`/tasks/${task.id}/join`, "POST");
      setDetail((previous) => (previous?.id === task.id ? joined : previous));
      await loadProject();
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  }
  const projectIdentifier = project?.identifier;
  const filtered = useMemo(
    () =>
      tasks.filter(
        (task) =>
          (!filters.q ||
            `${task.title} ${task.description} ${projectIdentifier}-${task.number} ${task.labels.join(" ")}`
              .toLowerCase()
              .includes(filters.q.toLowerCase())) &&
          (!filters.status || task.status === filters.status) &&
          (!filters.priority || task.priority === filters.priority) &&
          (!filters.assignee_id ||
            task.assignee_ids.includes(filters.assignee_id)) &&
          (!filters.sprint_id || task.sprint_id === filters.sprint_id),
      ),
    [filters, tasks, projectIdentifier],
  );
  const tasksByStatus = useMemo(() => {
    const groups = new Map<string, Task[]>(statuses.map((status) => [status, []]));
    for (const task of filtered) groups.get(task.status)?.push(task);
    return groups;
  }, [filtered]);
  const timelineTasks = useMemo(() => mode === "timeline"
    ? [...filtered].sort((a, b) => (a.due_date || "").localeCompare(b.due_date || ""))
    : [], [filtered, mode]);
  const taskPageKey = `${pid}:${JSON.stringify(filters)}`;
  useEffect(() => {
    setBulkSelection((current) => {
      if (!current?.size) return current;
      const visible = new Set(filtered.map((task) => task.id));
      const updated = [...current].filter(([id]) => visible.has(id));
      return updated.length === current.size ? current : new Map(updated);
    });
  }, [filtered]);
  const complete = tasks.filter((x) => x.status === "done").length,
    percent = tasks.length ? Math.round((complete / tasks.length) * 100) : 0,
    activeSprint = sprints.find((s) => s.status === "active");
  const currentDay = today();
  const overdue = useMemo(() => new Set(tasks.filter((task) =>
    task.due_date && task.due_date < currentDay && task.status !== "done" && task.status !== "cancelled"
  ).map((task) => task.id)), [tasks, currentDay]);
  const formatDate = (d: string | null) =>
    formatDisplayDate(d, locale) ?? (d ? "–" : t("noDeadline"));
  const open = (
    kind: Editor["kind"],
    data: Record<string, unknown> = {},
    isNew = true,
  ) => {
    setError("");
    setMobile(false);
    setAllTaskFields(false);
    setRestoredDraft(false);
    taskDraftKey.current = "";
    setEditor({ kind, data, isNew });
  };
  async function saveEditor(e: FormEvent) {
    e.preventDefault();
    if (!editor || busy) return;
    if (editor.kind === "task" && !String(editor.data.title || "").trim()) {
      setTaskTitleInvalid(true);
      document.getElementById("field-title")?.focus();
      return;
    }
    setBusy(true);
    setError("");
    const { kind, data, isNew } = editor;
    let url = "",
      method = isNew ? "POST" : "PUT",
      body = { ...data };
    try {
      if (kind === "task") {
        url = isNew ? `/projects/${pid}/tasks` : `/tasks/${data.id}`;
        body = {
          ...data,
          estimate: Number(data.estimate || 0),
          labels:
            typeof data.labels === "string"
              ? data.labels
                  .split(/[,،]/)
                  .map((x) => x.trim())
                  .filter(Boolean)
              : data.labels || [],
          assignee_id: data.assignee_id || null,
          sprint_id: data.sprint_id || null,
          module_id: data.module_id || null,
          parent_id: data.parent_id || null,
          due_date: data.due_date || null,
        };
      }
      if (kind === "project") {
        url = isNew ? `/workspaces/${wid}/projects` : `/projects/${data.id}`;
        if (data.accessOnly) {
          method = "PATCH";
          body = { restricted: !!data.restricted, member_ids: data.member_ids };
        } else {
          body = {
            ...data,
            archived: !!data.archived,
            restricted: !!data.restricted,
            locale,
          };
        }
      }
      if (kind === "sprint") {
        url = isNew ? `/projects/${pid}/sprints` : `/sprints/${data.id}`;
        body = { ...data, capacity: Number(data.capacity || 0) };
      }
      if (kind === "module" || kind === "page" || kind === "view") {
        const resource =
          kind === "module" ? "modules" : kind === "page" ? "pages" : "views";
        url = isNew
          ? `/projects/${pid}/${resource}`
          : `/${resource}/${data.id}`;
      }
      if (kind === "user") {
        url = isNew ? "/admin/users" : `/admin/users/${data.id}`;
        method = isNew ? "POST" : "PATCH";
        if (!isNew) {
          body = {
            name: data.name,
            admin: !!data.admin,
            active: !!data.active,
            ...(data.password ? { password: data.password } : {}),
          };
        }
      }
      if (kind === "teamUser") {
        url = `/workspaces/${wid}/members/create`;
        method = "POST";
        body = {
          name: data.name,
          email: data.email,
          password: data.password,
          role: data.role,
        };
      }
      if (kind === "workspace") url = "/workspaces";
      if (kind === "member") {
        url = isNew
          ? `/workspaces/${wid}/members`
          : `/workspaces/${wid}/members/${data.user_id}`;
        method = isNew ? "POST" : "PUT";
        body = isNew
          ? { email: data.email, role: data.role }
          : { role: data.role };
      }
      if (kind === "password") {
        url = "/me/password";
        method = "PUT";
      }
      const result = await api<Record<string, unknown>>(url, method, body);
      if (kind === "task") {
        if (isNew) taskDrafts.current.delete(taskDraftKey.current);
        const files = editor.files ?? [];
        for (const [index, file] of files.entries()) {
          try {
            await uploadTaskAttachment(result.id as string, file);
          } catch (error) {
            const saved = result as unknown as Task;
            setTasks((current) => current.some((item) => item.id === saved.id)
              ? current.map((item) => item.id === saved.id ? saved : item)
              : [saved, ...current]);
            setDetail((current) => current?.id === saved.id ? saved : current);
            setEditor({ ...editor, isNew: false, data: result, files: files.slice(index) });
            const reason = error instanceof Error ? ` (${error.message})` : "";
            setError(`${collaborationMessages[locale].attachmentSaveFailed} · ${file.name}${reason}`);
            return;
          }
        }
      }
      setEditor(null);
      if (kind === "password") {
        setUser(null);
        setError(t("passwordChanged"));
        return;
      }
      if (kind === "task" && detail && detail.id === data.id)
        setDetail(result as unknown as Task);
      if (kind === "workspace") {
        await loadWorkspaces();
        setWid(result.id as string);
      } else if (kind === "project") {
        await loadWorkspace();
        if (!data.accessOnly) setPid(result.id as string);
      } else if (kind === "user") {
        setUsers(await api<User[]>("/admin/users"));
        await loadWorkspace();
      } else if (kind === "member" || kind === "teamUser")
        await loadWorkspace();
      else await loadProject();
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  }
  async function moveTask(task: Task, status: string) {
    if (!writable || task.status === status) return;
    try {
      await api(`/tasks/${task.id}`, "PUT", { ...task, status });
      await loadProject();
    } catch (e) {
      showError(e);
      await loadProject().catch(() => {});
    }
  }
  async function updateTaskDetail(task: Task, changes: Partial<Task>) {
    if (!writable || busy) return false;
    setBusy(true);
    setError("");
    try {
      const updated = await api<Task>(`/tasks/${task.id}`, "PUT", {
        ...task,
        ...changes,
      });
      setTasks((current) =>
        current.map((item) => (item.id === task.id ? updated : item)),
      );
      setDetail((current) => (current?.id === task.id ? updated : current));
      return true;
    } catch (e) {
      showError(e);
      if (e instanceof ApiError && e.status === 409)
        await loadProject().catch(() => {});
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function sendComment(e: FormEvent) {
    e.preventDefault();
    if (!detail || !comment.trim()) return;
    setBusy(true);
    try {
      await api(`/tasks/${detail.id}/comments`, "POST", { body: comment });
      setComments(await api<Comment[]>(`/tasks/${detail.id}/comments`));
      setComment("");
      await loadProject();
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  }
  async function doDelete() {
    if (!deletion) return;
    setBusy(true);
    try {
      await api(deletion.url, "DELETE");
      deletion.after?.();
      setDeletion(null);
      await loadProject();
      await loadWorkspace();
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  }
  const newTask = (overrides: Record<string, unknown> = {}) => {
    const key = JSON.stringify([
      user?.id,
      pid,
      overrides.status,
      overrides.parent_id,
    ]);
    const draft = taskDrafts.current.get(key);
    open("task", draft ?? { ...blankTask, ...overrides });
    taskDraftKey.current = key;
    setRestoredDraft(!!draft);
  };
  const openProjectAccess = (entry: Project) =>
    open("project", { ...entry, accessOnly: true }, false);
  async function toggleProjectArchive(entry: Project) {
    try {
      await api(`/projects/${entry.id}`, "PATCH", {
        archived: !entry.archived,
      });
      await loadWorkspace();
    } catch (e) {
      showError(e);
    }
  }
  const newSprint = () =>
    open("sprint", {
      name: "",
      goal: "",
      start_date: today(),
      end_date: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
      status: "planned",
      capacity: 0,
    });
  const empty = (title: string, hint?: string, action?: ReactNode) => (
    <EmptyState
      className="empty k-empty--icon-plain"
      title={title}
      description={
        hint ||
        (title === t("projectHint") ? t("gettingStartedHint") : undefined)
      }
      actions={action}
      icon={
        [t("projectHint"), t("noTasks")].includes(title) ? (
          <img
            className="empty-orbit"
            src="/onboarding-orbit.webp"
            alt=""
            width={144}
            height={144}
          />
        ) : (
          <Orbit aria-hidden="true" size={38} />
        )
      }
    />
  );
  const issueTag = (task: Task) => (
    <span className="issue-id">
      {project?.identifier}-{task.number}
    </span>
  );
  const taskByline = (task: Task) => (
    <span className="task-byline">
      <span>
        {t("createdBy")} <bdi>{task.created_by_name || "–"}</bdi>
      </span>
      <span aria-hidden="true">·</span>
      <time dateTime={parseDisplayDate(task.created_at)?.toISOString()}>
        {formatDisplayDate(task.created_at, locale) ?? "–"}
      </time>
    </span>
  );
  const statusBadge = (status: string) => (
    <Badge variant="outline" className={`status status-${status}`}>
      <span className="status-dot" />
      {t(status)}
    </Badge>
  );
  const selectingTasks =
    bulkSelection !== null && section === "tasks" && writable;
  const selectionControl = (task: Task) =>
    selectingTasks
      ? {
          role: "checkbox",
          "aria-checked": bulkSelection?.has(task.id) ?? false,
          disabled:
            bulkBusy ||
            (bulkSelection?.size === 100 && !bulkSelection.has(task.id)),
          onClick: () => toggleTaskSelection(task),
        }
      : {
          onClick: () => {
            setDetail(task);
            setError("");
          },
        };
  const selectionMark = (task: Task) =>
    selectingTasks && (
      <span className="task-selection-mark" aria-hidden="true">
        {bulkSelection?.has(task.id) && <Check size={13} strokeWidth={2.5} />}
      </span>
    );
  const taskCard = (task: Task) => {
    const checks = taskChecklist(task.description);
    const people = taskPeople(task);
    return (
      <article
        key={task.id}
        className={`task-card${selectingTasks ? " is-selectable" : ""}`}
        data-selected={selectingTasks && bulkSelection?.has(task.id)}
        draggable={writable && !selectingTasks}
        onDragStart={(e) => e.dataTransfer.setData("text/taskorbit", task.id)}
      >
        <button className="task-open" {...selectionControl(task)}>
          {selectionMark(task)}
          <h3>{task.title}</h3>
          {issueTag(task)}
        </button>
        {taskByline(task)}
        {task.labels.length > 0 && (
          <div className="labels">
            {task.labels.map((l, index) => (
              <TaskLabelBadge
                key={`${l}-${index}`}
                name={l}
                color={task.label_colors?.[l]}
              />
            ))}
          </div>
        )}
        <div className="task-meta">
          <RecurrenceBadge task={task} locale={locale} />
          {checks.length > 0 && (
            <span className="card-checklist" title={copy.checklist}>
              <CheckCheck size={14} aria-hidden="true" />
              <bdi>
                {checklistCount.format(
                  checks.filter((item) => item.checked).length,
                )}{" "}
                / {checklistCount.format(checks.length)}
              </bdi>
            </span>
          )}
          <span className={`priority priority-${task.priority}`}>
            <span /> {t(task.priority)}
          </span>
          <span className="meta-end">
            {task.estimate > 0 && (
              <span>
                {task.estimate} {t("points")}
              </span>
            )}
            {task.due_date && (
              <span
                className={
                  overdue.has(task.id) ? "overdue" : ""
                }
              >
                <Clock size={12} />
                {formatDate(task.due_date)}
              </span>
            )}
            <span
              className="task-avatars"
              title={peopleFormatter.format(people.map((person) => person.name)) || t("unassigned")}
            >
              {people
                .slice(0, 3)
                .map((person) => (
                  <Avatar key={person.id} person={person} />
                ))}
              {people.length > 3 && (
                <span className="avatar">+{people.length - 3}</span>
              )}
            </span>
          </span>
        </div>
      </article>
    );
  };
  const errorBanner = error && (
    <div
      role="alert"
      id={!user || connection ? "entry-error" : undefined}
      className="error-banner"
    >
      <span>{error}</span>
      <Button
        variant="ghost"
        size="icon"
        aria-label={t("close")}
        onClick={() => setError("")}
      >
        <X size={16} />
      </Button>
    </div>
  );
  const languageControl = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="locale-trigger"
          aria-label={t("language")}
        >
          <span className="locale-flag" aria-hidden="true">
            {localeFlags[locale]}
          </span>
          {localeNames[locale]}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {(Object.keys(localeNames) as Locale[]).map((language) => (
          <DropdownMenuItem
            key={language}
            lang={language}
            dir={localeDirection(language)}
            onSelect={() => setLocale(language)}
          >
            <span className="locale-flag" aria-hidden="true">
              {localeFlags[language]}
            </span>
            {localeNames[language]}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
  const themeControl = (
    <Button
      variant="ghost"
      size="icon"
      aria-label={t(dark ? "light" : "dark")}
      title={t(dark ? "light" : "dark")}
      onClick={() => setDark(!dark)}
    >
      {dark ? <Sun size={17} /> : <Moon size={17} />}
    </Button>
  );
  const entryControls = (
    <>
      {languageControl}
      {themeControl}
    </>
  );
  if (!ready)
    return (
      <EntryShell
        brand={<Logo />}
        controls={entryControls}
        locale={locale}
        title={t("loading")}
        description={t("welcomeHint")}
      >
        <div className="entry-loading" role="status">
          <LoaderCircle
            className="entry-spinner"
            size={22}
            aria-hidden="true"
          />
          {t("loading")}
        </div>
      </EntryShell>
    );
  if (connection)
    return (
      <EntryShell
        brand={<Logo />}
        controls={entryControls}
        locale={locale}
        title={t("connection")}
        description={t("serverHint")}
        supplement={<Updates locale={locale} native compact />}
      >
        {errorBanner}
        <form
          className="entry-form"
          aria-busy={busy}
          onSubmit={async (event) => {
            event.preventDefault();
            if (busy) return;
            setBusy(true);
            setError("");
            try {
              await invoke("connect_server", { address: serverUrl.trim() });
            } catch (error) {
              showError(typeof error === "string" ? new Error(error) : error);
            } finally {
              setBusy(false);
            }
          }}
        >
          <div className="entry-field">
            <Label htmlFor="server">{t("serverUrl")}</Label>
            <Input
              id="server"
              type="url"
              dir="ltr"
              autoComplete="url"
              autoCapitalize="none"
              spellCheck={false}
              value={serverUrl}
              onChange={(event) => setServerUrl(event.target.value)}
              required
              readOnly={busy}
              aria-describedby={
                error ? "server-hint entry-error" : "server-hint"
              }
              placeholder="https://tasks.example.com"
            />
            <p id="server-hint" className="entry-field-hint">
              {t("serverAddressHint")}
            </p>
          </div>
          <Button disabled={busy} type="submit" className="entry-submit">
            {busy ? (
              <LoaderCircle
                className="entry-spinner"
                size={17}
                aria-hidden="true"
              />
            ) : (
              <ArrowRight size={17} aria-hidden="true" />
            )}
            {t(busy ? "connecting" : "connect")}
          </Button>
        </form>
        {rememberedServer && (
          <Button
            variant="outline"
            className="w-full mt-3"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await invoke("resume_server");
              } catch (error) {
                showError(typeof error === "string" ? new Error(error) : error);
              } finally {
                setBusy(false);
              }
            }}
          >
            {t("backToWorkspace")}
          </Button>
        )}
      </EntryShell>
    );
  if (recovery !== "none")
    return (
      <PasswordRecovery
        locale={locale}
        token={recovery === "reset" ? resetToken : ""}
        brand={<Logo />}
        controls={entryControls}
        onBack={() => {
          setRecovery("none");
          setError("");
          setAuthForm((f) => ({ ...f, password: "" }));
          if (resetToken) {
            setUser(null);
            const url = new URL(location.href);
            url.searchParams.delete("reset");
            history.replaceState(null, "", url);
          }
        }}
      />
    );
  if (!user)
    return (
      <EntryShell
        brand={<Logo />}
        controls={entryControls}
        locale={locale}
        title={t(setup ? "setup" : "login")}
        description={t(setup ? "setupHint" : "loginHint")}
      >
        {errorBanner}
        <form
          className="entry-form"
          onSubmit={signIn}
          aria-busy={busy}
          aria-describedby={error ? "entry-error" : undefined}
        >
          {setup && (
            <>
              <div className="entry-field">
                <Label htmlFor="name">{t("name")}</Label>
                <Input
                  id="name"
                  autoComplete="name"
                  value={authForm.name}
                  required
                  maxLength={200}
                  readOnly={busy}
                  onChange={(event) =>
                    setAuthForm({ ...authForm, name: event.target.value })
                  }
                />
              </div>
              <div className="entry-field">
                <Label htmlFor="workspace">{t("workspace")}</Label>
                <Input
                  id="workspace"
                  autoComplete="organization"
                  value={authForm.workspace}
                  required
                  readOnly={busy}
                  onChange={(event) =>
                    setAuthForm({ ...authForm, workspace: event.target.value })
                  }
                />
              </div>
            </>
          )}
          <div className="entry-field">
            <Label htmlFor="email">{t("email")}</Label>
            <Input
              id="email"
              type="email"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              dir="ltr"
              required
              value={authForm.email}
              readOnly={busy}
              placeholder="you@example.com"
              onChange={(event) =>
                setAuthForm({ ...authForm, email: event.target.value })
              }
            />
          </div>
          <div className="entry-field">
            <Label htmlFor="password">{t("password")}</Label>
            <div className="entry-password">
              <Input
                id="password"
                type={passwordVisible ? "text" : "password"}
                dir="ltr"
                autoComplete={setup ? "new-password" : "current-password"}
                minLength={setup ? 12 : 1}
                maxLength={128}
                required
                value={authForm.password}
                readOnly={busy}
                aria-describedby={setup ? "password-hint" : undefined}
                onChange={(event) =>
                  setAuthForm({ ...authForm, password: event.target.value })
                }
              />
              <Button
                variant="ghost"
                size="icon"
                type="button"
                aria-label={t(
                  passwordVisible ? "hidePassword" : "showPassword",
                )}
                aria-pressed={passwordVisible}
                onClick={() => setPasswordVisible(!passwordVisible)}
              >
                {passwordVisible ? <EyeOff size={18} /> : <Eye size={18} />}
              </Button>
            </div>
            {setup && (
              <p id="password-hint" className="entry-field-hint">
                {t("passwordHint")}
              </p>
            )}
          </div>
          <Button type="submit" disabled={busy} className="entry-submit">
            {busy ? (
              <LoaderCircle
                className="entry-spinner"
                size={17}
                aria-hidden="true"
              />
            ) : (
              <ArrowRight size={17} aria-hidden="true" />
            )}
            {t(
              busy
                ? setup
                  ? "creatingInstance"
                  : "signingIn"
                : setup
                  ? "create"
                  : "login",
            )}
          </Button>
        </form>
        {!setup && (
          <Button
            className="forgot-password"
            variant="ghost"
            type="button"
            onClick={() => {
              setError("");
              setRecovery("request");
            }}
          >
            {t("forgotPassword")}
          </Button>
        )}
      </EntryShell>
    );

  return (
    <div className="app-shell">
      {compact && mobile && (
        <button
          className="mobile-backdrop"
          aria-label={t("close")}
          onClick={() => setMobile(false)}
        />
      )}
      <aside
        ref={sidebarRef}
        className={`sidebar ${mobile ? "is-open" : ""}`}
        inert={compact && !mobile}
        role={compact && mobile ? "dialog" : undefined}
        aria-modal={compact && mobile ? true : undefined}
        aria-label={t("projects")}
        onKeyDown={(event) => {
          if (
            !compact ||
            !mobile ||
            event.defaultPrevented ||
            !event.currentTarget.contains(event.target as Node)
          )
            return;
          if (event.key === "Escape") {
            event.preventDefault();
            setMobile(false);
          }
          if (event.key === "Tab") {
            const items = Array.from(
              sidebarRef.current?.querySelectorAll<HTMLElement>(
                'button:not(:disabled), a[href], input, [tabindex="0"]',
              ) || [],
            ).filter((el) => el.getClientRects().length);
            const target = event.shiftKey ? items.at(-1) : items[0];
            if (
              (event.shiftKey && document.activeElement === items[0]) ||
              (!event.shiftKey && document.activeElement === items.at(-1))
            ) {
              event.preventDefault();
              target?.focus();
            }
          }
        }}
      >
        <div className="sidebar-brand">
          <Logo />
          <Button
            ref={sidebarCloseRef}
            className="sidebar-close"
            variant="ghost"
            size="icon"
            aria-label={t("close")}
            onClick={() => setMobile(false)}
          >
            <X size={20} />
          </Button>
        </div>
        <div className="workspace-switch">
          <Picker
            value={wid}
            onChange={(v) => {
              setWid(v);
              setSection("overview");
            }}
            options={workspaces.map((w) => ({ id: w.id, name: w.name }))}
            label={t("workspace")}
            empty={!workspaces.length ? t("empty") : undefined}
          />
          {!!user.admin && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("newWorkspace")}
              onClick={() => open("workspace", { name: "" })}
            >
              <Plus size={15} />
            </Button>
          )}
        </div>
        <nav className="main-nav">
          {(
            [
              ["myWork", List],
              ["overview", LayoutDashboard],
              ["tasks", CheckCheck],
              ["sprints", Orbit],
              ["modules", Layers],
              ["pages", BookOpen],
              ["activity", ActivityIcon],
            ] as const
          ).map(([s, Icon]) => (
            <button
              key={s}
              className={section === s ? "active" : ""}
              aria-current={section === s ? "page" : undefined}
              onClick={() => {
                setSection(s);
                setMobile(false);
              }}
            >
              <Icon size={18} />
              <span>{t(s)}</span>
              {s === "tasks" && (
                <span className="nav-count">{tasks.length}</span>
              )}
            </button>
          ))}
        </nav>
        <div className="sidebar-label">
          <span>{t("projects")}</span>
          {canManage && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("newProject")}
              onClick={() =>
                open("project", {
                  name: "",
                  identifier: "",
                  description: "",
                  color: "#7d4b0b",
                  archived: false,
                })
              }
            >
              <Plus size={15} />
            </Button>
          )}
        </div>
        <nav className="project-nav">
          {[...projects].sort(pinOrder).map((p) => (
            <SidebarRow
              key={p.id}
              name={p.name}
              active={p.id === pid}
              actionsLabel={`${t("rowActions")} · ${p.name}`}
              description={
                [
                  p.restricted ? t("privateProject") : "",
                  p.archived ? t("archived") : "",
                ]
                  .filter(Boolean)
                  .join(" · ") || undefined
              }
              icon={
                <span className="project-dot" style={{ background: p.color }} />
              }
              end={
                <>
                  {pins.includes(p.id) && <Pin size={12} aria-hidden="true" />}
                  {!!p.restricted && <LockKeyhole size={13} />}
                  {!!p.archived && <Archive size={13} />}
                </>
              }
              onOpen={() => {
                setPid(p.id);
                setSection("tasks");
                setMobile(false);
              }}
            >
              <DropdownMenuItem onSelect={() => togglePin(p.id)}>
                {pins.includes(p.id) ? <PinOff /> : <Pin />}
                {t(pins.includes(p.id) ? "unpin" : "pin")}
              </DropdownMenuItem>
              {canManage && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => openProjectAccess(p)}>
                    <LockKeyhole /> {t("projectAccess")}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() => void toggleProjectArchive(p)}
                  >
                    <Archive /> {t(p.archived ? "restore" : "archive")}
                  </DropdownMenuItem>
                </>
              )}
            </SidebarRow>
          ))}
          {!projects.length && (
            <p className="sidebar-empty">{t("projectHint")}</p>
          )}
        </nav>
        {views.length > 0 && (
          <>
            <div className="sidebar-label">{t("views")}</div>
            <nav className="project-nav">
              {[...views].sort(pinOrder).map((v) => (
                <SidebarRow
                  key={v.id}
                  name={v.name}
                  actionsLabel={`${t("rowActions")} · ${v.name}`}
                  icon={<Filter size={14} />}
                  end={
                    pins.includes(v.id) && <Pin size={12} aria-hidden="true" />
                  }
                  onOpen={() => {
                    setFilters(v.filters);
                    setSection("tasks");
                    setMobile(false);
                  }}
                >
                  <DropdownMenuItem onSelect={() => togglePin(v.id)}>
                    {pins.includes(v.id) ? <PinOff /> : <Pin />}
                    {t(pins.includes(v.id) ? "unpin" : "pin")}
                  </DropdownMenuItem>
                  {canManage && writable && (
                    <DropdownMenuItem
                      variant="destructive"
                      onSelect={() => {
                        setMobile(false);
                        setDeletion({
                          url: `/views/${v.id}`,
                          after: () => {
                            if (pins.includes(v.id)) togglePin(v.id);
                          },
                        });
                      }}
                    >
                      <Trash2 /> {t("delete")}
                    </DropdownMenuItem>
                  )}
                </SidebarRow>
              ))}
            </nav>
          </>
        )}
        <div className="sidebar-bottom">
          <Button
            className="sidebar-refresh"
            variant="ghost"
            disabled={busy}
            onClick={() => {
              setMobile(false);
              void refresh();
            }}
          >
            <RefreshCw size={16} />
            {t("refresh")}
          </Button>
          <nav className="main-nav">
            {(
              [
                ["members", Users],
                ["settings", Settings],
                ...(user.admin ? [["admin", Shield]] : []),
              ] as [Section, typeof Users][]
            ).map(([s, Icon]) => (
              <button
                key={s}
                className={section === s ? "active" : ""}
                onClick={() => {
                  setSection(s);
                  setMobile(false);
                }}
              >
                <Icon size={17} />
                {t(s)}
              </button>
            ))}
          </nav>
          <div className="user-block">
            <Avatar className="large" person={user} />
            <span>
              <strong>{user.name}</strong>
              <small>
                {user.admin
                  ? t("instanceAdmin")
                  : t(workspace?.role || "member")}
              </small>
            </span>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("logout")}
              onClick={signOut}
            >
              <LogOut size={16} />
            </Button>
          </div>
        </div>
      </aside>
      <main className="main" inert={compact && mobile}>
        <header className="topbar">
          <Button
            className="mobile-toggle"
            variant="ghost"
            size="icon"
            aria-label={t("projects")}
            aria-expanded={mobile}
            onClick={(event) => {
              drawerOpenerRef.current = event.currentTarget;
              setMobile(!mobile);
            }}
          >
            <Menu size={18} />
          </Button>
          <div className="breadcrumbs">
            <span>
              {section === "myWork"
                ? "TaskOrbit"
                : workspace?.name || "TaskOrbit"}
            </span>
            <ChevronRight size={13} />
            {section !== "myWork" && (
              <>
                <span>{project?.name || t("projects")}</span>
                <ChevronRight size={13} />
              </>
            )}
            <strong>{t(section)}</strong>
          </div>
          <div className="topbar-actions">
            <Button
              variant="ghost"
              className="workspace-search"
              aria-label={t("globalSearch")}
              onClick={() => setSearchOpen(true)}
            >
              <Search size={17} />
              <span className="search-label">{t("searchEverything")}</span>
              <kbd dir="ltr">Ctrl K</kbd>
            </Button>
            <Inbox
              locale={locale}
              revision={liveRevision}
              onSelect={navigateResult}
            />
            {languageControl}
            {themeControl}
            <Button
              className="desktop-refresh"
              variant="ghost"
              size="icon"
              disabled={busy}
              aria-label={t("refresh")}
              onClick={refresh}
            >
              <RefreshCw size={16} />
            </Button>
          </div>
        </header>
        <div className="content">
          <WebUpdateNotice locale={locale} />
          {errorBanner}
          <div className={`page-header section-${section}`}>
            <div>
              <h1>
                {project && section === "tasks" ? project.name : t(section)}
              </h1>
              <p>
                {section === "overview"
                  ? formatDate(today())
                  : section === "tasks"
                    ? `${filtered.length} / ${tasks.length}`
                    : section === "sprints"
                      ? t("sprintHint")
                      : section === "modules"
                        ? t("moduleHint")
                        : section === "pages"
                          ? t("pagesHint")
                          : section === "members"
                            ? t("teamHint")
                            : ""}
              </p>
            </div>
            <div className="header-actions">
              {project && section === "tasks" && canManage && (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t("projectAccess")}
                  title={t("projectAccess")}
                  onClick={() => openProjectAccess(project)}
                >
                  <LockKeyhole size={16} />
                </Button>
              )}
              {pid && ["overview", "tasks"].includes(section) && (
                <ProjectTransfer
                  projectId={pid}
                  projectName={project?.name || ""}
                  canImport={canManage && writable}
                  locale={locale}
                  after={loadProject}
                />
              )}
              {!!project?.archived && (
                <Badge variant="secondary">{t("archived")}</Badge>
              )}
              {!canWrite && <Badge variant="outline">{t("readOnly")}</Badge>}
              {writable && pid && ["overview", "tasks"].includes(section) && (
                <Button onClick={() => newTask()}>
                  <Plus size={16} />
                  {t("newTask")}
                </Button>
              )}
              {writable && pid && section === "sprints" && (
                <Button onClick={newSprint}>
                  <Plus size={16} />
                  {t("newSprint")}
                </Button>
              )}
              {writable && pid && section === "modules" && (
                <Button
                  onClick={() => open("module", { name: "", description: "" })}
                >
                  <Plus size={16} />
                  {t("newModule")}
                </Button>
              )}
              {writable && pid && section === "pages" && (
                <Button onClick={() => open("page", { title: "", body: "" })}>
                  <Plus size={16} />
                  {t("newPage")}
                </Button>
              )}
              {canManage && wid && section === "members" && (
                <>
                  <Button
                    variant="outline"
                    onClick={() =>
                      open("member", { user_id: "", role: "member" })
                    }
                  >
                    <Plus size={16} />
                    {t("addMember")}
                  </Button>
                  <Button
                    onClick={() =>
                      open("teamUser", {
                        name: "",
                        email: "",
                        password: "",
                        role: "member",
                      })
                    }
                  >
                    <Plus size={16} />
                    {t("newUser")}
                  </Button>
                </>
              )}
              {!!user.admin && section === "admin" && (
                <Button
                  onClick={() =>
                    open("user", {
                      name: "",
                      email: "",
                      password: "",
                      admin: false,
                      active: true,
                    })
                  }
                >
                  <Plus size={16} />
                  {t("newUser")}
                </Button>
              )}
            </div>
          </div>
          {section === "myWork" ? (
            <MyWork
              key={user.id}
              locale={locale}
              revision={liveRevision}
              t={t}
              formatDate={formatDate}
              onOpen={(item) =>
                navigateResult(
                  {
                    ...item,
                    kind: "task",
                    reference: item.identifier + "-" + item.number,
                  },
                  true,
                )
              }
            />
          ) : !pid && !["members", "admin", "settings"].includes(section) ? (
            empty(
              t("projectHint"),
              undefined,
              canManage && wid ? (
                <Button
                  onClick={() =>
                    open("project", {
                      name: "",
                      identifier: "",
                      description: "",
                      color: "#7d4b0b",
                    })
                  }
                >
                  <Plus size={16} />
                  {t("newProject")}
                </Button>
              ) : undefined,
            )
          ) : (
            <>
              {section === "overview" && (
                <>
                  {tasks.length === 0 && writable && (
                    <div className="first-step">
                      <img
                        src="/onboarding-orbit.webp"
                        alt=""
                        width={88}
                        height={88}
                      />
                      <div>
                        <h2>{t("gettingStartedTitle")}</h2>
                        <p>{t("noTasksHint")}</p>
                      </div>
                      <Button onClick={() => newTask()}>
                        <Plus size={16} />
                        {t("newTask")}
                      </Button>
                    </div>
                  )}
                  <div className="overview-stats">
                    {[
                      [t("total"), tasks.length, CheckCheck],
                      [t("progress"), `${percent}%`, Orbit],
                      [t("overdue"), overdue.size, Clock],
                      [
                        t("unassigned"),
                        tasks.filter(
                          (x) => !x.assignee_ids.length && x.status !== "done",
                        ).length,
                        Users,
                      ],
                    ].map(([label, value, Icon]) => {
                      const I = Icon as typeof Users;
                      return (
                        <Card key={String(label)}>
                          <CardContent className="stat-content">
                            <div>
                              <span>{String(label)}</span>
                              <strong>{String(value)}</strong>
                            </div>
                            <I size={22} />
                          </CardContent>
                        </Card>
                      );
                    })}
                  </div>
                  <div className="overview-grid">
                    <section className="panel">
                      <div className="panel-heading">
                        <h2>{t("myWork")}</h2>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setSection("myWork")}
                        >
                          {t("all")}
                          <ArrowUpRight size={14} />
                        </Button>
                      </div>
                      {tasks.filter(
                        (x) =>
                          x.assignee_ids.includes(user.id) &&
                          !["done", "cancelled"].includes(x.status),
                      ).length
                        ? tasks
                            .filter(
                              (x) =>
                                x.assignee_ids.includes(user.id) &&
                                !["done", "cancelled"].includes(x.status),
                            )
                            .slice(0, 6)
                            .map((task) => (
                              <button
                                key={task.id}
                                className="work-row"
                                onClick={() => setDetail(task)}
                              >
                                <span
                                  className={`row-dot dot-${task.status}`}
                                />
                                {issueTag(task)}
                                <strong>{task.title}</strong>
                                {statusBadge(task.status)}
                              </button>
                            ))
                        : empty(t("empty"))}
                    </section>
                    <section className="panel">
                      <div className="panel-heading">
                        <h2>{t("sprints")}</h2>
                        <Orbit size={18} />
                      </div>
                      {activeSprint ? (
                        <div className="sprint-summary">
                          <Badge className="sprint-active-badge">
                            {t("active")}
                          </Badge>
                          <h3>{activeSprint.name}</h3>
                          <p>{activeSprint.goal}</p>
                          <span className="sprint-dates">
                            {formatDate(activeSprint.start_date)} —{" "}
                            {formatDate(activeSprint.end_date)}
                          </span>
                          <div className="progress-track">
                            <span
                              style={{
                                width: `${tasks.filter((x) => x.sprint_id === activeSprint.id).length ? (tasks.filter((x) => x.sprint_id === activeSprint.id && x.status === "done").length / tasks.filter((x) => x.sprint_id === activeSprint.id).length) * 100 : 0}%`,
                              }}
                            />
                          </div>
                          <Button
                            variant="outline"
                            onClick={() => {
                              setFilters({
                                ...blankFilters,
                                sprint_id: activeSprint.id,
                              });
                              setSection("tasks");
                            }}
                          >
                            {t("tasks")}
                            <ArrowUpRight size={14} />
                          </Button>
                        </div>
                      ) : (
                        empty(
                          t("empty"),
                          undefined,
                          writable ? (
                            <Button variant="outline" onClick={newSprint}>
                              {t("newSprint")}
                            </Button>
                          ) : undefined,
                        )
                      )}
                    </section>
                    <section className="panel">
                      <div className="panel-heading">
                        <h2>{t("status")}</h2>
                        <span>{tasks.length}</span>
                      </div>
                      <div className="status-breakdown">
                        {statuses.map((s) => (
                          <div key={s}>
                            <span>{statusBadge(s)}</span>
                            <div className="progress-track">
                              <span
                                className={`bar-${s}`}
                                style={{
                                  width: `${tasks.length ? (tasks.filter((x) => x.status === s).length / tasks.length) * 100 : 0}%`,
                                }}
                              />
                            </div>
                            <strong>
                              {tasks.filter((x) => x.status === s).length}
                            </strong>
                          </div>
                        ))}
                      </div>
                    </section>
                    <section className="panel">
                      <div className="panel-heading">
                        <h2>{t("activity")}</h2>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setSection("activity")}
                        >
                          {t("all")}
                        </Button>
                      </div>
                      <div className="activity-list">
                        {activities.slice(0, 5).map((a) => (
                          <div key={a.id}>
                            <span className="avatar">{a.name.slice(0, 1)}</span>
                            <span>
                              <strong>{a.name}</strong> {t(a.action)}
                              <small>{formatDate(a.created_at)}</small>
                            </span>
                          </div>
                        ))}
                        {!activities.length && empty(t("empty"))}
                      </div>
                    </section>
                  </div>
                </>
              )}
              {section === "tasks" && (
                <>
                  <div className="tasks-toolbar">
                    <div className="search-box">
                      <Search size={16} />
                      <Input
                        ref={searchRef}
                        aria-label={t("search")}
                        placeholder={t("search")}
                        value={filters.q}
                        onChange={(e) =>
                          setFilters({ ...filters, q: e.target.value })
                        }
                      />
                    </div>
                    <div className="task-view-controls">
                      <div className="view-switch">
                        {(
                          [
                            ["board", LayoutGrid],
                            ["list", List],
                            ["timeline", CalendarDays],
                          ] as const
                        ).map(([v, Icon]) => (
                          <Button
                            key={v}
                            variant={mode === v ? "secondary" : "ghost"}
                            size="sm"
                            aria-pressed={mode === v}
                            onClick={() => setMode(v)}
                          >
                            <Icon size={15} />
                            {t(v)}
                          </Button>
                        ))}
                      </div>
                      {writable && (
                        <BulkActions
                          projectId={pid}
                          tasks={filtered}
                          members={assignableMembers}
                          sprints={sprints}
                          locale={locale}
                          after={loadProject}
                          selection={bulkSelection}
                          onSelection={setBulkSelection}
                          busy={bulkBusy}
                          onBusy={setBulkBusy}
                        />
                      )}
                    </div>
                  </div>
                  <div className="mobile-filter-toggle">
                    <Button
                      variant={filtersOpen ? "secondary" : "outline"}
                      aria-expanded={filtersOpen}
                      aria-controls="task-filters"
                      onClick={() => setFiltersOpen(!filtersOpen)}
                    >
                      <Filter size={16} />
                      {t("filters")}
                      {Object.entries(filters).filter(
                        ([key, value]) => key !== "q" && value,
                      ).length > 0 && (
                        <Badge variant="secondary">
                          {
                            Object.entries(filters).filter(
                              ([key, value]) => key !== "q" && value,
                            ).length
                          }
                        </Badge>
                      )}
                    </Button>
                    <span>
                      {filtered.length} {t("tasks")}
                    </span>
                  </div>
                  <div
                    id="task-filters"
                    className={`filter-bar ${filtersOpen ? "is-expanded" : ""}`}
                  >
                    <Filter size={15} />
                    <Picker
                      value={filters.status}
                      onChange={(v) => setFilters({ ...filters, status: v })}
                      options={optionList(statuses).map((option) => ({
                        ...option,
                        icon: statusIcons[option.id],
                      }))}
                      label={t("status")}
                      empty={t("status") + ": " + t("all")}
                      emptyIcon={List}
                    />
                    <Picker
                      value={filters.priority}
                      onChange={(v) => setFilters({ ...filters, priority: v })}
                      options={optionList(priorities)}
                      label={t("priority")}
                      empty={t("priority") + ": " + t("all")}
                    />
                    <Picker
                      value={filters.assignee_id}
                      onChange={(v) =>
                        setFilters({ ...filters, assignee_id: v })
                      }
                      options={members.map((m) => ({ id: m.id, name: m.name }))}
                      label={t("assignee_id")}
                      empty={t("assignee_id") + ": " + t("all")}
                    />
                    <Picker
                      value={filters.sprint_id}
                      onChange={(v) => setFilters({ ...filters, sprint_id: v })}
                      options={sprints.map((s) => ({ id: s.id, name: s.name }))}
                      label={t("sprint_id")}
                      empty={t("sprint_id") + ": " + t("all")}
                    />
                    {Object.values(filters).some(Boolean) && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setFilters(blankFilters)}
                      >
                        {t("clear")}
                      </Button>
                    )}
                  </div>
                  {!filtered.length && mode !== "board" ? (
                    empty(
                      t("noTasks"),
                      t("noTasksHint"),
                      writable ? (
                        <Button onClick={() => newTask()}>
                          {t("newTask")}
                        </Button>
                      ) : undefined,
                    )
                  ) : mode === "board" ? (
                    <div className="board-region">
                      <div
                        className="mobile-status-tabs"
                        role="tablist"
                        aria-label={t("status")}
                      >
                        {statuses.map((status, index) => (
                          <button
                            key={status}
                            id={`board-tab-${status}`}
                            role="tab"
                            aria-selected={mobileStatus === status}
                            aria-controls={`board-column-${status}`}
                            tabIndex={mobileStatus === status ? 0 : -1}
                            onClick={() => setMobileStatus(status)}
                            onKeyDown={(event) => {
                              let next: number | undefined;
                              const rtl = localeDirection(locale) === "rtl";
                              if (event.key === "Home") next = 0;
                              if (event.key === "End")
                                next = statuses.length - 1;
                              if (event.key === "ArrowRight")
                                next =
                                  (index + (rtl ? -1 : 1) + statuses.length) %
                                  statuses.length;
                              if (event.key === "ArrowLeft")
                                next =
                                  (index + (rtl ? 1 : -1) + statuses.length) %
                                  statuses.length;
                              if (next !== undefined) {
                                event.preventDefault();
                                setMobileStatus(statuses[next]);
                                document
                                  .getElementById(`board-tab-${statuses[next]}`)
                                  ?.focus();
                              }
                            }}
                          >
                            <span className={`row-dot dot-${status}`} />
                            {t(status)}
                            <span>
                              {tasksByStatus.get(status)?.length ?? 0}
                            </span>
                          </button>
                        ))}
                      </div>
                      <BoardViewport
                        key={pid}
                        columnCount={statuses.length}
                        compact={compact}
                        locale={locale}
                      >
                        {statuses.map((s) => (
                          <section
                            key={s}
                            id={`board-column-${s}`}
                            className={`board-column ${mobileStatus === s ? "mobile-current" : ""}`}
                            role={compact ? "tabpanel" : undefined}
                            aria-labelledby={
                              compact ? `board-tab-${s}` : undefined
                            }
                            tabIndex={compact ? 0 : undefined}
                            onDragOver={(e) => {
                              if (writable && !selectingTasks)
                                e.preventDefault();
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              if (!writable || selectingTasks) return;
                              const item = tasks.find(
                                (x) =>
                                  x.id ===
                                  e.dataTransfer.getData("text/taskorbit"),
                              );
                              if (item) moveTask(item, s);
                            }}
                          >
                            <div className="column-header">
                              <span className={`row-dot dot-${s}`} />
                              <h2>{t(s)}</h2>
                              <span>
                                {tasksByStatus.get(s)?.length ?? 0}
                              </span>
                              {writable && (
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  aria-label={t("newTask") + " " + t(s)}
                                  onClick={() => newTask({ status: s })}
                                >
                                  <Plus size={15} />
                                </Button>
                              )}
                            </div>
                            <div className="column-items">
                              {(!compact || mobileStatus === s) && (
                                <TaskPage key={taskPageKey} items={tasksByStatus.get(s) ?? []} pageSize={24} locale={locale}>
                                  {(pageItems, controls) => <>{controls}{pageItems.map(taskCard)}</>}
                                </TaskPage>
                              )}
                              {writable && (
                                <Button
                                  variant="ghost"
                                  className="add-card"
                                  onClick={() => newTask({ status: s })}
                                >
                                  <Plus size={15} />
                                  {t("newTask")}
                                </Button>
                              )}
                            </div>
                          </section>
                        ))}
                      </BoardViewport>
                    </div>
                  ) : mode === "list" ? (
                    <TaskPage key={taskPageKey} items={filtered} pageSize={50} locale={locale}>
                      {(pageItems, controls) => <>{controls}<div className="table-wrap task-table">
                      <table>
                        <thead>
                          <tr>
                            <th>{t("issueId")}</th>
                            <th>{t("title")}</th>
                            <th>{t("status")}</th>
                            <th>{t("priority")}</th>
                            <th>{t("assignee_id")}</th>
                            <th>{t("due_date")}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {pageItems.map((task) => (
                            <tr
                              key={task.id}
                              data-selected={
                                selectingTasks && bulkSelection?.has(task.id)
                              }
                            >
                              <td>{issueTag(task)}</td>
                              <td className="task-title-cell">
                                <button
                                  className="title-link"
                                  {...selectionControl(task)}
                                >
                                  {selectionMark(task)}
                                  {task.title}
                                </button>
                                {taskByline(task)}
                              </td>
                              <td data-label={t("status")}>
                                {statusBadge(task.status)}
                              </td>
                              <td data-label={t("priority")}>
                                <span
                                  className={`priority priority-${task.priority}`}
                                >
                                  {t(task.priority)}
                                </span>
                              </td>
                              <td data-label={t("assignee_id")}>
                                {taskAssignees(task) || "–"}
                              </td>
                              <td data-label={t("due_date")}>
                                {formatDate(task.due_date)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                      </>}
                    </TaskPage>
                  ) : (
                    <TaskPage key={taskPageKey} items={timelineTasks} pageSize={40} locale={locale}>
                      {(pageItems, controls) => {
                        const groups = new Map<string, Task[]>();
                        for (const task of pageItems) {
                          const date = task.due_date || "";
                          const group = groups.get(date);
                          if (group) group.push(task);
                          else groups.set(date, [task]);
                        }
                        return <div className="timeline-list">
                          {controls}
                          {[...groups].map(([date, group]) => (
                            <section key={date}>
                              <h3><CalendarDays size={18} />{formatDate(date || null)}</h3>
                              <div>{group.map(taskCard)}</div>
                            </section>
                          ))}
                        </div>;
                      }}
                    </TaskPage>
                  )}
                  {views.length > 0 && (
                    <div className="saved-views">
                      {views.map((v) => (
                        <div key={v.id}>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setFilters(v.filters)}
                          >
                            {v.name}
                          </Button>
                          {canManage && (
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={t("delete") + " " + v.name}
                              onClick={() =>
                                setDeletion({ url: `/views/${v.id}` })
                              }
                            >
                              <X size={12} />
                            </Button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
              {section === "sprints" && (
                <div className="resource-grid">
                  {sprints.map((s) => {
                    const items = tasks.filter((x) => x.sprint_id === s.id),
                      done = items.filter((x) => x.status === "done").length;
                    return (
                      <Card key={s.id} id={`resource-${s.id}`} tabIndex={-1}>
                        <CardContent className="resource-card">
                          <div className="resource-heading">
                            {statusBadge(s.status)}
                            {writable && (
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label={t("edit") + " " + s.name}
                                onClick={() => open("sprint", { ...s }, false)}
                              >
                                <MoreHorizontal size={18} />
                              </Button>
                            )}
                          </div>
                          <h2>{s.name}</h2>
                          <p>{s.goal}</p>
                          <span className="muted">
                            {formatDate(s.start_date)} —{" "}
                            {formatDate(s.end_date)}
                          </span>
                          <div className="progress-track">
                            <span
                              style={{
                                width: `${items.length ? (done / items.length) * 100 : 0}%`,
                              }}
                            />
                          </div>
                          <div className="resource-footer">
                            <span>
                              {done} / {items.length} {t("tasks")}
                            </span>
                            <SprintReportButton
                              sprint={s}
                              locale={locale}
                              revision={
                                liveRevision +
                                tasks.length +
                                tasks.reduce((sum, v) => sum + v.version, 0)
                              }
                            />
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                setFilters({
                                  ...blankFilters,
                                  sprint_id: s.id,
                                });
                                setSection("tasks");
                              }}
                            >
                              {t("tasks")}
                              <ArrowUpRight size={15} />
                            </Button>
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })}
                  {!sprints.length && empty(t("empty"))}
                </div>
              )}
              {section === "modules" && (
                <div className="resource-grid">
                  {modules.map((m) => (
                    <Card key={m.id}>
                      <CardContent className="resource-card">
                        <div className="resource-heading">
                          <Layers size={22} />
                          {writable && (
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  aria-label={t("edit") + " " + m.name}
                                >
                                  <MoreHorizontal size={16} />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent>
                                <DropdownMenuItem
                                  onClick={() =>
                                    open("module", { ...m }, false)
                                  }
                                >
                                  {t("edit")}
                                </DropdownMenuItem>
                                {canManage && (
                                  <DropdownMenuItem
                                    onClick={() =>
                                      setDeletion({ url: `/modules/${m.id}` })
                                    }
                                  >
                                    {t("delete")}
                                  </DropdownMenuItem>
                                )}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          )}
                        </div>
                        <h2>{m.name}</h2>
                        <p>{m.description}</p>
                        <span>
                          {
                            tasks.filter(
                              (x) =>
                                x.module_id === m.id && x.status === "done",
                            ).length
                          }{" "}
                          / {tasks.filter((x) => x.module_id === m.id).length}{" "}
                          {t("tasks")}
                        </span>
                      </CardContent>
                    </Card>
                  ))}
                  {!modules.length && empty(t("empty"))}
                </div>
              )}
              {section === "pages" && (
                <div className="pages-list">
                  {pages.map((p) => (
                    <section
                      key={p.id}
                      id={`resource-${p.id}`}
                      tabIndex={-1}
                      className="panel document"
                    >
                      <div className="panel-heading">
                        <h2>
                          <BookOpen size={18} />
                          {p.title}
                        </h2>
                        <div>
                          {writable && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => open("page", { ...p }, false)}
                            >
                              {t("edit")}
                            </Button>
                          )}
                          {canManage && writable && (
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={t("delete") + " " + p.title}
                              onClick={() =>
                                setDeletion({ url: `/pages/${p.id}` })
                              }
                            >
                              <Trash2 size={15} />
                            </Button>
                          )}
                        </div>
                      </div>
                      <div className="document-body">
                        {p.body ? (
                          <DocumentMarkdown value={p.body} />
                        ) : (
                          t("empty")
                        )}
                      </div>
                    </section>
                  ))}
                  {!pages.length && empty(t("empty"))}
                </div>
              )}
              {section === "activity" && (
                <div className="panel activity-full">
                  {activities.map((a) => (
                    <div key={a.id} className="activity-row">
                      <span className="avatar">{a.name.slice(0, 1)}</span>
                      <div>
                        <strong>{a.name}</strong> <span>{t(a.action)}</span>
                        <p>
                          {(JSON.parse(a.detail) as { title?: string }).title}
                        </p>
                      </div>
                      <time>{formatDate(a.created_at)}</time>
                    </div>
                  ))}
                  {!activities.length && empty(t("empty"))}
                </div>
              )}
              {section === "members" && (
                <>
                  <div className="table-wrap members-table">
                    <table>
                      <thead>
                        <tr>
                          <th>{t("name")}</th>
                          <th>{t("email")}</th>
                          <th>{t("role")}</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {members.map((m) => (
                          <tr key={m.id}>
                            <td>
                              <span className="member-name">
                                <Avatar person={m} />
                                {m.name}
                              </span>
                            </td>
                            <td className="member-email">
                              <span dir="ltr">{m.email}</span>
                            </td>
                            <td>
                              {t(
                                m.role === "admin"
                                  ? "administrator"
                                  : m.role || "member",
                              )}
                            </td>
                            <td>
                              {canManage && m.id !== user.id && (
                                <>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() =>
                                      open(
                                        "member",
                                        { user_id: m.id, role: m.role },
                                        false,
                                      )
                                    }
                                  >
                                    {t("edit")}
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() =>
                                      setDeletion({
                                        url: `/workspaces/${wid}/members/${m.id}`,
                                      })
                                    }
                                  >
                                    {t("remove")}
                                  </Button>
                                </>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
              {section === "admin" && !!user.admin && (
                <>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>{t("name")}</th>
                          <th>{t("email")}</th>
                          <th>{t("role")}</th>
                          <th>{t("status")}</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {users.map((u) => (
                          <tr key={u.id}>
                            <td>{u.name}</td>
                            <td dir="ltr">{u.email}</td>
                            <td>{u.admin ? t("instanceAdmin") : t("user")}</td>
                            <td>
                              <Badge
                                variant={u.active ? "secondary" : "outline"}
                              >
                                {u.active ? t("active") : t("cancelled")}
                              </Badge>
                            </td>
                            <td>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() =>
                                  open(
                                    "user",
                                    {
                                      ...u,
                                      admin: !!u.admin,
                                      active: !!u.active,
                                      password: "",
                                    },
                                    false,
                                  )
                                }
                              >
                                {t("edit")}
                              </Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <section className="panel settings-panel">
                    <h2>{t("export")}</h2>
                    <p>{t("exportHint")}</p>
                    <Button variant="outline" asChild>
                      <a href="/api/admin/export" download>
                        <Download size={16} />
                        {t("export")}
                      </a>
                    </Button>
                  </section>
                </>
              )}
              {section === "settings" && (
                <WorkspaceSettings
                  label={t("settings")}
                  dir={localeDirection(locale)}
                  sections={[
                    {
                      id: "account",
                      label: copy.account,
                      content: (
                        <>
                          <section className="panel settings-panel profile-panel">
                            <h2>{t("profile")}</h2>
                            <div className="profile-identity">
                              <Avatar
                                person={user}
                                className="profile-avatar"
                              />
                              <div>
                                <strong>{user.name}</strong>
                                <p dir="ltr">{user.email}</p>
                              </div>
                            </div>
                            <div className="profile-controls">
                              <input
                                id="profile-photo"
                                type="file"
                                className="sr-only"
                                aria-label={t("uploadPhoto")}
                                accept="image/jpeg,image/png,image/webp"
                                disabled={busy}
                                onChange={(event) => {
                                  const file = event.currentTarget.files?.[0];
                                  event.currentTarget.value = "";
                                  if (file) void changePhoto(file);
                                }}
                              />
                              <label
                                className="photo-upload"
                                htmlFor="profile-photo"
                              >
                                <Camera size={16} /> {t("uploadPhoto")}
                              </label>
                              {user.photo_revision && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  disabled={busy}
                                  onClick={() => void changePhoto()}
                                >
                                  {t("removePhoto")}
                                </Button>
                              )}
                            </div>
                            <p className="muted">{t("photoHint")}</p>
                          </section>
                          <section className="panel settings-panel">
                            <h2>{copy.security}</h2>
                            <Button
                              variant="outline"
                              onClick={() =>
                                open("password", { current: "", password: "" })
                              }
                            >
                              {t("changePassword")}
                            </Button>
                          </section>
                        </>
                      ),
                    },
                    {
                      id: "appearance",
                      label: copy.appearance,
                      content: (
                        <section className="panel settings-panel">
                          <h2>{t("theme")}</h2>
                          <div className="settings-row">
                            <span>{t("language")}</span>
                            {languageControl}
                          </div>
                          <div className="settings-row">
                            <span>{t("theme")}</span>
                            <div
                              className="theme-options"
                              role="group"
                              aria-label={t("theme")}
                            >
                              <Button
                                variant={!dark ? "secondary" : "ghost"}
                                size="sm"
                                aria-pressed={!dark}
                                onClick={() => setDark(false)}
                              >
                                <Sun size={16} />
                                {t("light")}
                              </Button>
                              <Button
                                variant={dark ? "secondary" : "ghost"}
                                size="sm"
                                aria-pressed={dark}
                                onClick={() => setDark(true)}
                              >
                                <Moon size={16} />
                                {t("dark")}
                              </Button>
                            </div>
                          </div>
                        </section>
                      ),
                    },
                    {
                      id: "integrations",
                      label: copy.connections,
                      content: (
                        <McpIntegrations
                          locale={locale}
                          admin={user.admin === 1}
                        />
                      ),
                    },
                    ...(canManage
                      ? [
                          {
                            id: "project",
                            label: t("projectSettings"),
                            content: project ? (
                              <section className="panel settings-panel">
                                <h2>{t("projectSettings")}</h2>
                                <p>{project.name}</p>
                                <Button
                                  variant="outline"
                                  onClick={() =>
                                    open(
                                      "project",
                                      {
                                        ...project,
                                        archived: !!project.archived,
                                      },
                                      false,
                                    )
                                  }
                                >
                                  {t("edit")}
                                </Button>
                                <Button
                                  variant="ghost"
                                  onClick={() =>
                                    void toggleProjectArchive(project)
                                  }
                                >
                                  <Archive size={16} />
                                  {t(project.archived ? "restore" : "archive")}
                                </Button>
                              </section>
                            ) : (
                              <p>{t("projectHint")}</p>
                            ),
                          },
                        ]
                      : []),
                    ...(user.admin === 1
                      ? [
                          {
                            id: "updates",
                            label: copy.updates,
                            content: <Updates locale={locale} />,
                          },
                        ]
                      : []),
                  ]}
                />
              )}
            </>
          )}
        </div>
        <footer className="app-footer">
          <span>TaskOrbit {appVersion}</span>
          <a
            href="https://github.com/sajadjanat/taskorbit"
            target="_blank"
            rel="noreferrer"
          >
            GitHub
          </a>
        </footer>
      </main>
      <nav
        className="mobile-bottom-nav"
        aria-label={t("mobileNavigation")}
        inert={compact && mobile}
      >
        {(
          [
            ["myWork", List],
            ["tasks", CheckCheck],
            ["members", Users],
          ] as const
        ).map(([target, Icon]) => (
          <button
            key={target}
            aria-current={section === target ? "page" : undefined}
            onClick={() => {
              setSection(target);
              setMobile(false);
            }}
          >
            <Icon size={20} />
            <span>{t(target)}</span>
          </button>
        ))}
        <button
          aria-label={t("moreNavigation")}
          aria-expanded={mobile}
          onClick={(event) => {
            drawerOpenerRef.current = event.currentTarget;
            setMobile(true);
          }}
        >
          <Menu size={20} />
          <span>{t("moreNavigation")}</span>
        </button>
      </nav>
      <GlobalSearch
        open={searchOpen}
        setOpen={setSearchOpen}
        locale={locale}
        onSelect={navigateResult}
      />
      <Dialog
        open={!!editor}
        onOpenChange={(v) => {
          if (!v && !busy) setEditor(null);
        }}
      >
        <DialogContent
          className={`editor-dialog${editor?.kind === "page" ? " document-editor-dialog" : ""}${editor?.kind === "task" ? " task-editor-dialog" : ""}`}
          showCloseButton={editor?.kind !== "task"}
        >
          <DialogHeader
            className={
              editor?.kind === "task" ? "task-editor-header" : undefined
            }
          >
            <DialogTitle>
              {editor
                ? t(
                    editor.data.accessOnly
                      ? "projectAccess"
                      : editor.kind === "password"
                        ? "changePassword"
                        : editor.isNew
                          ? (
                              {
                                task: "newTask",
                                project: "newProject",
                                sprint: "newSprint",
                                module: "newModule",
                                page: "newPage",
                                user: "newUser",
                                teamUser: "newUser",
                                workspace: "newWorkspace",
                                view: "viewSave",
                                member: "addMember",
                              } as const
                            )[editor.kind]
                          : "edit",
                  )
                : ""}
            </DialogTitle>
            <DialogDescription>
              {editor?.data.accessOnly
                ? String(editor.data.name)
                : editor?.kind === "task" || editor?.kind === "page"
                  ? project?.name
                  : editor?.kind === "teamUser"
                    ? t("createTeamAccountHint")
                    : editor?.kind === "user"
                      ? t("passwordHint")
                      : t("save")}
            </DialogDescription>
          </DialogHeader>
          {editor && (
            <form
              onSubmit={saveEditor}
              className={
                editor.kind === "task" ? "task-editor-form" : undefined
              }
              onInvalidCapture={(event) => {
                if (editor.kind !== "task") return;
                const details = (event.target as HTMLElement).closest(
                  "details",
                );
                if (details) details.open = true;
              }}
            >
              {errorBanner}
              {editor.kind === "task" ? (
                (() => {
                  const fields = editorFields(editor);
                  const field = (key: string) =>
                    renderEditorField(
                      fields.find((item) => item.key === key)!,
                      true,
                    );
                  return (
                    <div className="task-editor-body">
                      {editor.kind === "task" && editor.isNew && (
                        <div className="quick-task-options">
                          {restoredDraft && (
                            <div className="draft-status">
                              <span role="status">{copy.draft}</span>
                              <KitButton
                                variant="Secondary"
                                size="sm"
                                onClick={() => {
                                  taskDrafts.current.delete(
                                    taskDraftKey.current,
                                  );
                                  setRestoredDraft(false);
                                  setAllTaskFields(false);
                                  setEditor({
                                    ...editor,
                                    data: {
                                      ...blankTask,
                                      status: editor.data.status,
                                      parent_id: editor.data.parent_id,
                                    },
                                  });
                                }}
                              >
                                {copy.discard}
                              </KitButton>
                            </div>
                          )}
                        </div>
                      )}

                      {field("title")}
                      {field("description")}
                      <p className="workflow-note" id="task-description-hint">
                        {copy.descriptionHint}
                      </p>
                      <div className="task-editor-properties">
                        {field("status")}
                        {field("priority")}
                        {field("assignee_id")}
                        {field("due_date")}
                      </div>
                      <TaskEditorAttachments locale={locale} files={editor.files ?? []} busy={busy}
                        onChange={(files) => setEditor((current) => current?.kind === "task" ? { ...current, files } : current)} />
                      <details
                        className="task-editor-more"
                        open={allTaskFields}
                        onToggle={(event) =>
                          setAllTaskFields(event.currentTarget.open)
                        }
                      >
                        <summary>
                          {t("taskMoreDetails")}
                          <ChevronDown size={16} aria-hidden="true" />
                        </summary>
                        <div className="task-editor-secondary">
                          {field("sprint_id")}
                          {field("module_id")}
                          {field("parent_id")}
                          {field("recurrence")}
                          {field("estimate")}
                          {field("labels")}
                        </div>
                        <p className="workflow-note template-hint">
                          {t("recurrenceHint")}
                        </p>
                      </details>
                    </div>
                  );
                })()
              ) : (
                <div className="form-grid">
                  {!editor.data.accessOnly &&
                    editorFields(editor).map((field) =>
                      renderEditorField(field),
                    )}
                </div>
              )}
              {editor.kind === "project" && (
                <fieldset className="project-access-editor">
                  <legend>{t("projectAccess")}</legend>
                  <label>
                    <input
                      type="checkbox"
                      checked={!!editor.data.restricted}
                      onChange={(event) =>
                        setEditor({
                          ...editor,
                          data: {
                            ...editor.data,
                            restricted: event.target.checked,
                          },
                        })
                      }
                    />
                    {t("selectedMembers")}
                  </label>
                  <p className="muted">
                    {t(
                      editor.data.restricted
                        ? "projectAccessHint"
                        : "everyoneInWorkspace",
                    )}
                  </p>
                  {!!editor.data.restricted && (
                    <div className="project-access-list">
                      {members
                        .filter((m) => m.active && m.role !== "admin")
                        .map((member) => {
                          const selected =
                            (editor.data.member_ids as string[] | undefined) ||
                            [];
                          return (
                            <label key={member.id}>
                              <input
                                type="checkbox"
                                checked={selected.includes(member.id)}
                                onChange={(event) =>
                                  setEditor({
                                    ...editor,
                                    data: {
                                      ...editor.data,
                                      member_ids: event.target.checked
                                        ? [...selected, member.id]
                                        : selected.filter(
                                            (id) => id !== member.id,
                                          ),
                                    },
                                  })
                                }
                              />
                              <Avatar person={member} />
                              {member.name}
                            </label>
                          );
                        })}
                    </div>
                  )}
                </fieldset>
              )}
              {editor.kind === "project" && editor.isNew && (
                <p className="workflow-note template-hint">
                  {t("templateHint")}
                </p>
              )}
              <div
                className={
                  editor.kind === "task" || editor.kind === "page"
                    ? "dialog-actions task-editor-actions"
                    : "dialog-actions"
                }
              >
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => setEditor(null)}
                >
                  {t("cancel")}
                </Button>
                <Button type="submit" disabled={busy}>
                  {busy ? t("loading") : t("save")}
                </Button>
              </div>
            </form>
          )}
          {editor?.kind === "task" && (
            <DialogClose aria-label={t("close")}>
              <X size={18} aria-hidden="true" />
            </DialogClose>
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!detail}
        onOpenChange={(v) => {
          if (!v) setDetail(null);
        }}
      >
        <DialogContent className="detail-dialog">
          <DialogHeader>
            <DialogTitle className="detail-title">
              {detail && (
                <>
                  {issueTag(detail)}
                  <span>{detail.title}</span>
                </>
              )}
            </DialogTitle>
            <DialogDescription className="detail-byline">
              {detail && (
                <>
                  <span>
                    <span>{t("createdBy")}</span>{" "}
                    <bdi>{detail.created_by_name || "–"}</bdi>
                  </span>
                  {statusBadge(detail.status)}
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          {detail && (
            <>
              <div className="detail-actions">
                {writable &&
                  (detail.assignee_ids.includes(user.id) ? (
                    <Badge className="join-confirmation" variant="secondary">
                      {t("joinedTask")}
                    </Badge>
                  ) : (
                    <Button
                      size="sm"
                      disabled={busy}
                      onClick={() => void joinTask(detail)}
                    >
                      <UserPlus size={15} />
                      {t("joinTask")}
                    </Button>
                  ))}
                {writable && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setDetail(null);
                      open("task", { ...detail }, false);
                    }}
                  >
                    {t("edit")}
                  </Button>
                )}
                {writable && detail.created_by === user.id && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setDetail(null);
                      newTask({ parent_id: detail.id });
                    }}
                  >
                    <Plus size={14} />
                    {t("addSubtask")}
                  </Button>
                )}
                {canManage && writable && (
                  <Button
                    variant="destructive"
                    className="detail-delete"
                    size="sm"
                    onClick={() =>
                      setDeletion({
                        url: `/tasks/${detail.id}`,
                        after: () => setDetail(null),
                      })
                    }
                  >
                    <Trash2 size={14} /> {t("delete")}
                  </Button>
                )}
              </div>
              <div className="detail-summary">
                <div>
                  <span>{t("status")}</span>
                  {writable ? (
                    <Picker
                      label={t("status")}
                      value={detail.status}
                      options={optionList(statuses)}
                      onChange={(status) =>
                        void updateTaskDetail(detail, { status })
                      }
                    />
                  ) : (
                    statusBadge(detail.status)
                  )}
                </div>
                <div>
                  <span>{t("assignee_id")}</span>
                  <strong>{taskAssignees(detail) || t("unassigned")}</strong>
                </div>
                <div>
                  <span>{t("priority")}</span>
                  {writable ? (
                    <Picker
                      label={t("priority")}
                      value={detail.priority}
                      options={optionList(priorities)}
                      onChange={(priority) =>
                        void updateTaskDetail(detail, { priority })
                      }
                    />
                  ) : (
                    <strong>{t(detail.priority)}</strong>
                  )}
                </div>
                <div>
                  <span>{t("due_date")}</span>
                  <strong>{formatDate(detail.due_date)}</strong>
                </div>
              </div>
              <div className="detail-content">
                <div className="detail-main">
                  <TaskDescription
                    key={detail.id}
                    description={detail.description}
                    editable={writable}
                    busy={busy}
                    addLabel={copy.addCheck}
                    itemLabel={copy.checkItem}
                    onSave={(description) =>
                      updateTaskDetail(detail, { description })
                    }
                  />
                  {detail.labels.length > 0 && (
                    <div className="labels">
                      {detail.labels.map((l, index) => (
                        <TaskLabelBadge
                          key={`${l}-${index}`}
                          name={l}
                          color={detail.label_colors?.[l]}
                        />
                      ))}
                    </div>
                  )}
                  {tasks.some((x) => x.parent_id === detail.id) && (
                    <h3>{t("subtasks")}</h3>
                  )}
                  {tasks
                    .filter((x) => x.parent_id === detail.id)
                    .map((x) => (
                      <button
                        className="work-row"
                        key={x.id}
                        onClick={() => setDetail(x)}
                      >
                        {issueTag(x)}
                        <strong>{x.title}</strong>
                        {statusBadge(x.status)}
                      </button>
                    ))}
                  <details className="task-extra-options">
                    <summary>{copy.extras}</summary>
                    <TaskExtras
                      key={detail.id}
                      revision={liveRevision}
                      task={detail}
                      tasks={tasks}
                      writable={writable}
                      locale={locale}
                      onError={showError}
                      onOpen={setDetail}
                    />
                  </details>
                  <h3>
                    <MessageSquare size={17} />
                    {t("comments")}
                  </h3>
                  <div className="comments">
                    {comments.map((c) => (
                      <article key={c.id}>
                        <header>
                          <Avatar
                            person={
                              members.find(
                                (member) => member.id === c.user_id,
                              ) || { id: c.user_id, name: c.name }
                            }
                          />
                          <strong>{c.name}</strong>
                          <time>{formatDate(c.created_at)}</time>
                        </header>
                        <p>{c.body}</p>
                      </article>
                    ))}
                  </div>
                  {writable && (
                    <form onSubmit={sendComment}>
                      <Textarea
                        aria-label={t("comment")}
                        placeholder={t("comment")}
                        value={comment}
                        maxLength={10000}
                        onChange={(e) => setComment(e.target.value)}
                        required
                      />
                      <Button
                        type="submit"
                        disabled={busy || !comment.trim()}
                        size="sm"
                      >
                        {t("send")}
                      </Button>
                    </form>
                  )}
                </div>
                <section className="detail-property-panel">
                  <h3>{t("taskProperties")}</h3>
                  <dl className="detail-properties">
                    {[
                      ["createdOn", formatDate(detail.created_at)],
                      [
                        "sprint_id",
                        sprints.find((x) => x.id === detail.sprint_id)?.name ||
                          "–",
                      ],
                      [
                        "module_id",
                        modules.find((x) => x.id === detail.module_id)?.name ||
                          "–",
                      ],
                      ["estimate", String(detail.estimate)],
                      [
                        "parent_id",
                        tasks.find((x) => x.id === detail.parent_id)?.title ||
                          "–",
                      ],
                    ].map(([k, v]) => (
                      <div key={k}>
                        <dt>{t(k)}</dt>
                        <dd>{v}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              </div>
              {errorBanner}
            </>
          )}
        </DialogContent>
      </Dialog>
      <AlertDialog
        open={!!deletion}
        onOpenChange={(v) => {
          if (!v && !busy) setDeletion(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteConfirm")}</AlertDialogTitle>
            <AlertDialogDescription>{t("removeHint")}</AlertDialogDescription>
          </AlertDialogHeader>
          {errorBanner}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={(e) => {
                e.preventDefault();
                doDelete();
              }}
            >
              {t("delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );

  function renderEditorField(field: EditorField, taskStyle = false) {
    if (!editor) return null;
    const value = editor.data[field.key];
    const set = (next: unknown) => {
      const data = { ...editor.data, [field.key]: next };
      if (editor.kind === "task" && editor.isNew)
        taskDrafts.current.set(taskDraftKey.current, data);
      setEditor({ ...editor, data });
    };
    if (editor.kind === "page" && field.key === "body") {
      return (
        <div key={field.key} className="field wide">
          <DocumentEditor
            locale={locale}
            label={t("body")}
            value={String(value ?? "")}
            onChange={set}
          />
        </div>
      );
    }
    const Icon = taskStyle ? taskFieldIcons[field.key] : undefined;
    const taskClass =
      taskStyle && (field.key === "title" || field.key === "description")
        ? ` task-editor-${field.key}`
        : "";
    const className = taskStyle
      ? `field task-editor-field${taskClass}`
      : field.wide
        ? "field wide"
        : "field";
    const invalid = taskStyle && field.key === "title" && taskTitleInvalid;
    return (
      <div key={field.key} className={className}>
        <Label htmlFor={"field-" + field.key}>
          {Icon && <Icon size={16} aria-hidden="true" />}
          {taskStyle && field.key === "labels"
            ? taskLabelTitle(locale)
            : t(field.key)}
        </Label>
        {taskStyle && field.key === "labels" ? (
          <TaskLabelsEditor
            id="field-labels"
            locale={locale}
            labels={
              Array.isArray(value)
                ? value
                : typeof value === "string"
                  ? value
                      .split(/[,،]/)
                      .map((item) => item.trim())
                      .filter(Boolean)
                  : []
            }
            colors={
              (editor.data.label_colors as
                Record<string, string> | undefined) ?? {}
            }
            onChange={(labels, colors) => {
              const data = { ...editor.data, labels, label_colors: colors };
              if (editor.isNew)
                taskDrafts.current.set(taskDraftKey.current, data);
              setEditor({ ...editor, data });
            }}
          />
        ) : taskStyle && field.key === "due_date" ? (
          <TaskDatePicker
            id={"field-" + field.key}
            label={t(field.key)}
            locale={locale}
            value={typeof value === "string" ? value : ""}
            onChange={set}
          />
        ) : field.options ? (
          <Picker
            value={String(
              value ||
                (field.key === "template"
                  ? "blank"
                  : field.key === "recurrence"
                    ? "none"
                    : ""),
            )}
            onChange={(v) => set(v)}
            options={
              taskStyle && field.key === "status"
                ? field.options.map((option) => ({
                    ...option,
                    icon: statusIcons[option.id],
                  }))
                : field.options
            }
            label={t(field.key)}
            empty={field.nullable ? t("none") : undefined}
          />
        ) : field.type === "textarea" ? (
          <Textarea
            id={"field-" + field.key}
            aria-describedby={taskStyle ? "task-description-hint" : undefined}
            rows={field.key === "body" ? 12 : taskStyle ? 2 : 4}
            value={String(value || "")}
            maxLength={30000}
            onChange={(event) => set(event.target.value)}
          />
        ) : field.type === "checkbox" ? (
          <div className="checkbox-field">
            <input
              id={"field-" + field.key}
              type="checkbox"
              checked={!!value}
              onChange={(event) => set(event.target.checked)}
            />
            <span>{t(field.key)}</span>
          </div>
        ) : (
          <Input
            id={"field-" + field.key}
            type={field.type || "text"}
            value={
              field.key === "labels" && Array.isArray(value)
                ? value.join(", ")
                : String(value ?? "")
            }
            required={field.required}
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? "task-title-error" : undefined}
            min={field.type === "number" ? 0 : undefined}
            max={
              field.type === "number"
                ? field.key === "capacity"
                  ? 100000
                  : 1000
                : undefined
            }
            minLength={
              field.type === "password" && field.required ? 12 : undefined
            }
            maxLength={
              field.key === "identifier"
                ? 10
                : field.type === "password"
                  ? 128
                  : 200
            }
            dir={
              ["email", "identifier", "password"].includes(field.key)
                ? "ltr"
                : undefined
            }
            onInvalid={(event) => {
              if (taskStyle && field.key === "title") {
                event.preventDefault();
                setTaskTitleInvalid(true);
                event.currentTarget.focus();
              }
            }}
            onChange={(event) => {
              if (
                taskStyle &&
                field.key === "title" &&
                event.target.value.trim()
              )
                setTaskTitleInvalid(false);
              set(
                field.key === "identifier"
                  ? event.target.value.toUpperCase()
                  : event.target.value,
              );
            }}
          />
        )}
        {invalid && (
          <p id="task-title-error" className="task-editor-error" role="alert">
            {t("taskTitleRequired")}
          </p>
        )}
      </div>
    );
  }

  function editorFields(e: Editor) {
    const fields: EditorField[] = [];
    const add = (key: string, extra: Omit<EditorField, "key"> = {}) =>
      fields.push({ key, ...extra });
    if (
      [
        "workspace",
        "module",
        "sprint",
        "project",
        "user",
        "teamUser",
        "view",
      ].includes(e.kind)
    )
      add("name", { required: true, wide: true });
    if (["task", "page"].includes(e.kind))
      add("title", { required: true, wide: true });
    if (["task", "module", "project"].includes(e.kind))
      add("description", { type: "textarea", wide: true });
    if (e.kind === "project") {
      add("identifier", { required: true });
      add("color", { type: "color" });
      if (e.isNew)
        add("template", {
          options: optionList(["blank", "software", "campaign", "operations"]),
          wide: true,
        });
    }
    if (e.kind === "sprint") {
      add("goal", { type: "textarea", wide: true });
      add("start_date", { type: "date", required: true });
      add("end_date", { type: "date", required: true });
      add("status", {
        options: optionList(["planned", "active", "completed"]),
      });
      add("capacity", { type: "number" });
    }
    if (e.kind === "task") {
      add("status", { options: optionList(statuses) });
      add("priority", { options: optionList(priorities) });
      add("assignee_id", {
        options: assignableMembers.map((m) => ({ id: m.id, name: m.name })),
        nullable: true,
      });
      add("sprint_id", {
        options: sprints.map((s) => ({ id: s.id, name: s.name })),
        nullable: true,
      });
      add("module_id", {
        options: modules.map((m) => ({ id: m.id, name: m.name })),
        nullable: true,
      });
      add("parent_id", {
        options: tasks
          .filter(
            (x) =>
              x.id !== e.data.id &&
              (x.created_by === user?.id ||
                x.id ===
                  tasks.find((task) => task.id === e.data.id)?.parent_id),
          )
          .map((x) => ({
            id: x.id,
            name: `${project?.identifier}-${x.number} ${x.title}`,
          })),
        nullable: true,
      });
      add("due_date", { type: "date" });
      add("recurrence", {
        options: optionList(["none", "daily", "weekly", "monthly"]),
      });
      add("estimate", { type: "number" });
      add("labels", { wide: true });
    }
    if (e.kind === "page") add("body", { type: "textarea", wide: true });
    if (e.kind === "user") {
      if (e.isNew) add("email", { type: "email", required: true });
      add("password", { type: "password", required: e.isNew, wide: true });
      add("admin", { type: "checkbox" });
      if (!e.isNew) add("active", { type: "checkbox" });
    }
    if (e.kind === "teamUser") {
      add("email", { type: "email", required: true, wide: true });
      add("password", { type: "password", required: true, wide: true });
      add("role", {
        options: optionList(["admin", "member", "viewer"]),
        wide: true,
      });
    }
    if (e.kind === "member") {
      if (e.isNew) add("email", { type: "email", required: true, wide: true });
      else
        add("user_id", {
          options: members
            .filter((x) => x.active)
            .map((u) => ({ id: u.id, name: `${u.name} (${u.email})` })),
          required: true,
          wide: true,
        });
      add("role", { options: optionList(["admin", "member", "viewer"]) });
    }
    if (e.kind === "password") {
      add("current", { type: "password", required: true, wide: true });
      add("password", { type: "password", required: true, wide: true });
    }
    if (e.kind === "task" && e.isNew) {
      const assignee = fields.findIndex((field) => field.key === "assignee_id");
      fields.splice(1, 0, ...fields.splice(assignee, 1));
    }
    return fields;
  }
}
