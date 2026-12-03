import { randomUUID } from "node:crypto";
import { z } from "zod";
import { projectAccessParams, projectAccessSql } from "./project-access.mjs";

const filters = z.object({
  query: z.string().max(200),
  status: z.enum([
    "active",
    "all",
    "today",
    "overdue",
    "doing",
    "review",
    "closed",
  ]),
  project: z.union([z.uuid(), z.literal("")]),
  sort: z.enum(["due", "recent", "priority"]),
  group: z.enum(["none", "project"]),
});

export function mountMyWork(app, { db, sessionOnly, fail }) {
  const views = db.prepare(
    "SELECT id,name,filters,pinned FROM personal_views WHERE user_id=? ORDER BY pinned DESC,name COLLATE NOCASE,id",
  );
  const listViews = (uid) =>
    views.all(uid).map((record) => ({
      ...record,
      filters: JSON.parse(record.filters),
      pinned: !!record.pinned,
    }));
  app.get("/api/me/work", sessionOnly, (req, res) => {
    res.json(
      db
        .prepare(
          `SELECT t.id,t.title,t.number,t.status,t.priority,t.due_date,t.updated_at,
              p.id AS project_id,p.name AS project_name,p.identifier,
              w.id AS workspace_id,w.name AS workspace_name,p.archived
       FROM tasks t JOIN projects p ON p.id=t.project_id
       JOIN workspaces w ON w.id=p.workspace_id
       WHERE (t.assignee_id=? OR EXISTS (
         SELECT 1 FROM task_participants tp WHERE tp.task_id=t.id AND tp.user_id=?
       )) AND ${projectAccessSql}
       ORDER BY t.updated_at DESC,t.id`,
        )
        .all(req.user.id, req.user.id, ...projectAccessParams(req.user)),
    );
  });
  app.get("/api/me/work-views", sessionOnly, (req, res) =>
    res.json(listViews(req.user.id)),
  );
  app.post("/api/me/work-views", sessionOnly, (req, res) => {
    const body = z
      .object({ name: z.string().trim().min(1).max(60), filters })
      .parse(req.body);
    const uid = req.user.id;
    const id = randomUUID();
    const saved = db
      .prepare(
        `INSERT INTO personal_views(id,user_id,name,filters)
      SELECT ?,?,?,? WHERE (SELECT COUNT(*) FROM personal_views WHERE user_id=?) < 30`,
      )
      .run(id, uid, body.name, JSON.stringify(body.filters), uid);
    if (!saved.changes) fail(409, "Personal view limit reached");
    res.status(201).json({ id, views: listViews(uid) });
  });
  app.patch("/api/me/work-views/:id", sessionOnly, (req, res) => {
    const body = z.object({ pinned: z.boolean() }).parse(req.body);
    const changed = db
      .prepare("UPDATE personal_views SET pinned=? WHERE id=? AND user_id=?")
      .run(Number(body.pinned), req.params.id, req.user.id);
    if (!changed.changes) fail(404, "Personal view not found");
    res.json(listViews(req.user.id));
  });
  app.delete("/api/me/work-views/:id", sessionOnly, (req, res) => {
    const changed = db
      .prepare("DELETE FROM personal_views WHERE id=? AND user_id=?")
      .run(req.params.id, req.user.id);
    if (!changed.changes) fail(404, "Personal view not found");
    res.json(listViews(req.user.id));
  });
}
