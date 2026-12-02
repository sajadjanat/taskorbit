import express from "express";
import { createHash } from "node:crypto";
import { projectAccessSql, projectAccessParams } from "./project-access.mjs";

export function mountPlaneArchive(app, db) {
  if (
    !db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='plane_migration_report'",
      )
      .get()
  )
    return false;
  const outer = express.Router();
  const escape = (value) =>
    String(value ?? "").replace(
      /[&<>"']/g,
      (character) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[character],
    );
  function html(title, body) {
    return `<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(title)} | TaskOrbit</title><style>body{font:16px/1.9 system-ui,sans-serif;max-width:1100px;margin:32px auto;padding:0 20px}a{overflow-wrap:anywhere}table{border-collapse:collapse;width:100%}td,th{padding:8px;border-bottom:1px solid #ccc;text-align:start}pre{white-space:pre-wrap;overflow-wrap:anywhere;direction:ltr;text-align:left;font:13px/1.7 monospace}article{white-space:pre-wrap}input{font:inherit}nav{margin-bottom:24px}</style><nav><a href="/">فضای کاری TaskOrbit</a> · <a href="/migration">آرشیو انتقال Plane</a></nav><h1>${escape(title)}</h1>${body}</html>`;
  }
  function identify(req, res, next) {
    res.set({
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "X-Frame-Options": "DENY",
      "Content-Security-Policy":
        "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    });
    const token = req.headers.cookie
      ?.split(";")
      .map((value) => value.trim())
      .find((value) => value.startsWith("taskorbit_session="))
      ?.slice(18);
    const user =
      token &&
      db
        .prepare(
          "SELECT u.* FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.token=? AND s.expires>? AND u.active=1",
        )
        .get(createHash("sha256").update(token).digest("hex"), Date.now());
    if (!user)
      return res
        .status(401)
        .type("html")
        .send(
          html(
            "ورود لازم است",
            '<p>ابتدا وارد حساب خود در <a href="/">TaskOrbit</a> شوید، سپس این نشانی را دوباره باز کنید.</p>',
          ),
        );
    req.archiveUser = user;
    next();
  }
  function admin(req, res, next) {
    if (!req.archiveUser.admin)
      return res
        .status(403)
        .type("html")
        .send(
          html(
            "دسترسی محدود",
            "<p>آرشیو کامل انتقال فقط برای مدیر سامانه در دسترس است.</p>",
          ),
        );
    next();
  }
  function canReadProject(user, projectId) {
    return !!db
      .prepare(`SELECT 1 FROM projects p WHERE p.id=? AND ${projectAccessSql}`)
      .get(projectId, ...projectAccessParams(user));
  }
  outer.get("/migration/resolve", identify, (req, res) => {
    const values =
      String(req.query.id || req.query.path || "").match(
        /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
      ) || [];
    let task;
    for (const id of values)
      task =
        db
          .prepare(
            "SELECT t.*,p.identifier,p.name AS project_name FROM tasks t JOIN projects p ON p.id=t.project_id WHERE t.id=?",
          )
          .get(id) || task;
    if (!task) return res.redirect(302, "/");
    if (!canReadProject(req.archiveUser, task.project_id))
      return res.status(403).send("Forbidden");
    const key = `${task.identifier}-${task.number}`;
    const comments = db
      .prepare(
        "SELECT c.body,u.name,c.created_at FROM comments c JOIN users u ON u.id=c.user_id WHERE task_id=? ORDER BY c.created_at",
      )
      .all(task.id);
    const attachments = db
      .prepare("SELECT id,name FROM attachments WHERE task_id=?")
      .all(task.id);
    res
      .type("html")
      .send(
        html(
          `${key}: ${task.title}`,
          `<p>این کار از Plane منتقل شده است. برای ویرایش، در <a href="/">فضای کاری</a> عبارت <b>${escape(key)}</b> را جست‌وجو کنید.</p><p>پروژه: ${escape(task.project_name)} · وضعیت: ${escape(task.status)}</p><article>${escape(task.description)}</article><h2>پیوست‌ها</h2><ul>${attachments.map((file) => `<li><a href="/api/attachments/${escape(file.id)}">${escape(file.name)}</a></li>`).join("")}</ul><h2>گفت‌وگو</h2>${comments.map((comment) => `<h3>${escape(comment.name)} · ${escape(comment.created_at)}</h3><article>${escape(comment.body)}</article>`).join("")}`,
        ),
      );
  });
  outer.use("/migration", identify, admin);
  outer.get("/migration", (req, res) => {
    const row = db
      .prepare("SELECT payload FROM plane_migration_report WHERE id=1")
      .get();
    if (!row) return res.status(404).send("Migration archive not installed");
    const report = JSON.parse(row.payload);
    const tables = db
      .prepare(
        "SELECT table_name,count(*) AS total,sum(source_deleted) AS deleted FROM plane_migration_records GROUP BY table_name ORDER BY table_name",
      )
      .all();
    const files = db
      .prepare(
        "SELECT id,filename,length(content) AS bytes FROM plane_migration_files ORDER BY filename",
      )
      .all();
    res
      .type("html")
      .send(
        html(
          "آرشیو انتقال از Plane",
          `<p>اطلاعات اصلی در بردهای TaskOrbit قابل استفاده‌اند. این بخش قالب اصلی متن‌ها، نسخه‌های پیشین، موارد حذف‌شده، تنظیمات قدیمی و همهٔ فایل‌های ذخیره‌شده را نگه می‌دارد.</p><p>تسک‌های منتقل‌شده: ${report.source_active_tasks} · تسک‌های حذف‌شده در آرشیو: ${report.source_deleted_tasks} · پروژه‌ها: ${report.projects}</p><p><a href="/migration/export">دریافت آرشیو اطلاعات تکمیلی با قالب JSON</a></p><form action="/migration/records"><label>جست‌وجو در آرشیو <input name="q" maxlength="200"></label><button>جست‌وجو</button></form><table><thead><tr><th>نوع اطلاعات</th><th>رکوردها</th><th>حذف‌شده</th></tr></thead><tbody>${tables.map((table) => `<tr><td><a href="/migration/records?table=${encodeURIComponent(table.table_name)}">${escape(table.table_name)}</a></td><td>${table.total}</td><td>${table.deleted}</td></tr>`).join("")}</tbody></table><h2>فایل‌های اصلی</h2><ul>${files.map((file) => `<li><a href="/migration/files/${escape(file.id)}">${escape(file.filename)}</a> (${file.bytes} bytes)</li>`).join("")}</ul>`,
        ),
      );
  });
  outer.get("/migration/records", (req, res) => {
    const table = String(req.query.table || "");
    const query = String(req.query.q || "").slice(0, 200);
    const offset = Math.max(
      0,
      Math.min(100000, Number.parseInt(req.query.offset, 10) || 0),
    );
    const deleted = req.query.deleted === "1";
    const clauses = [],
      parameters = [];
    if (table) {
      clauses.push("table_name=?");
      parameters.push(table);
    }
    if (query) {
      clauses.push("payload LIKE ?");
      parameters.push(`%${query}%`);
    }
    if (deleted) clauses.push("source_deleted=1");
    const where = clauses.length ? " WHERE " + clauses.join(" AND ") : "";
    const rows = db
      .prepare(
        "SELECT * FROM plane_migration_records" +
          where +
          " ORDER BY table_name,source_id LIMIT 100 OFFSET ?",
      )
      .all(...parameters, offset);
    const total = db
      .prepare("SELECT count(*) AS n FROM plane_migration_records" + where)
      .get(...parameters).n;
    const next = new URLSearchParams({
      table,
      q: query,
      offset: String(offset + 100),
      ...(deleted ? { deleted: "1" } : {}),
    });
    res.type("html").send(
      html(
        "رکوردهای آرشیو",
        `<p>${total} رکورد · نمایش از ${offset + 1}</p>${rows
          .map((row) => {
            const value = JSON.parse(row.payload);
            const label =
              value.name || value.title || value.display_name || row.source_id;
            return `<p><a href="/migration/record/${encodeURIComponent(row.table_name)}/${encodeURIComponent(row.source_id)}">${escape(row.table_name)}: ${escape(label)}</a>${row.source_deleted ? " · حذف‌شده" : ""}</p>`;
          })
          .join(
            "",
          )}${offset + 100 < total ? `<a href="/migration/records?${escape(next)}">صفحهٔ بعد</a>` : ""}`,
      ),
    );
  });
  outer.get("/migration/record/:table/:id", (req, res) => {
    const row = db
      .prepare(
        "SELECT * FROM plane_migration_records WHERE table_name=? AND source_id=?",
      )
      .get(req.params.table, req.params.id);
    if (!row) return res.status(404).send("Not found");
    const value = JSON.parse(row.payload);
    res
      .type("html")
      .send(
        html(
          "اطلاعات اصلی Plane",
          `<p>${escape(row.table_name)} · ${escape(row.source_id)}${row.source_deleted ? " · حذف‌شده در مبدأ" : ""}</p>${row.table_name === "issues" && !row.source_deleted ? `<p><a href="/migration/resolve?id=${escape(row.source_id)}">مشاهدهٔ کار منتقل‌شده</a></p>` : ""}<pre>${escape(JSON.stringify(value, null, 2))}</pre>`,
        ),
      );
  });
  outer.get("/migration/files/:id", (req, res) => {
    const file = db
      .prepare("SELECT * FROM plane_migration_files WHERE id=?")
      .get(req.params.id);
    if (!file) return res.status(404).send("Not found");
    res
      .attachment(file.filename)
      .type("application/octet-stream")
      .send(Buffer.from(file.content));
  });
  outer.get("/migration/export", (req, res) => {
    const records = db
      .prepare(
        "SELECT table_name,payload FROM plane_migration_records ORDER BY table_name,source_id",
      )
      .all();
    const data = {};
    for (const row of records)
      (data[row.table_name] ||= []).push(JSON.parse(row.payload));
    const files = db
      .prepare(
        "SELECT id,source_key,filename,sha256,length(content) AS bytes FROM plane_migration_files",
      )
      .all();
    res
      .attachment("plane-business-archive.json")
      .json({ records: data, files });
  });

  app.use(outer);
  return true;
}
