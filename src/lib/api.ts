export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export async function api<T = unknown>(
  url: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  let r: Response;
  try {
    r = await fetch("/api" + url, {
      method,
      credentials: "same-origin",
      headers:
        body instanceof Blob
          ? { "Content-Type": body.type }
          : body
            ? { "Content-Type": "application/json" }
            : {},
      body:
        body instanceof Blob ? body : body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, "Cannot reach server");
  }
  const data = await r.json();
  if (!r.ok) throw new ApiError(r.status, data.error || "Request failed");
  return data;
}
export type User = {
  id: string;
  name: string;
  email: string;
  admin: number;
  active: number;
  role?: string;
  photo_revision?: string | null;
};
export type Workspace = { id: string; name: string; role: string };
export type Project = {
  id: string;
  workspace_id: string;
  name: string;
  identifier: string;
  description: string;
  color: string;
  archived: number;
  restricted: boolean;
  member_ids: string[];
};
export type Task = {
  id: string;
  project_id: string;
  number: number;
  title: string;
  description: string;
  status: string;
  priority: string;
  assignee_id: string | null;
  assignee_ids: string[];
  sprint_id: string | null;
  module_id: string | null;
  parent_id: string | null;
  labels: string[];
  label_colors?: Record<string, string>;
  due_date: string | null;
  estimate: number;
  recurrence: "none" | "daily" | "weekly" | "monthly";
  version: number;
  created_at: string;
  created_by: string | null;
  created_by_name: string | null;
};
export type Sprint = {
  capacity: number;
  id: string;
  name: string;
  goal: string;
  start_date: string;
  end_date: string;
  status: string;
  project_id: string;
};
export type Module = { id: string; name: string; description: string };
export type Page = { id: string; title: string; body: string; version: number };
export type Filters = {
  q: string;
  status: string;
  priority: string;
  assignee_id: string;
  sprint_id: string;
};
export type View = { id: string; name: string; filters: Filters };
export type Activity = {
  id: number;
  name: string;
  action: string;
  detail: string;
  created_at: string;
  task_id: string;
};
export type Comment = {
  id: string;
  user_id: string;
  name: string;
  body: string;
  created_at: string;
};
