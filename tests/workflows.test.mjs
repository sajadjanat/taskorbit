import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createApp } from "../server/app.mjs";
import { nextDueDate, parseCsv } from "../server/workflows.mjs";
import { openDatabase } from "../server/db.mjs";

async function fixture(t, mailer = null) {
  const dir = mkdtempSync(path.join(tmpdir(), "taskorbit-workflows-"));
  const { app, db, closeRealtime } = createApp({
    database: path.join(dir, "db.sqlite"),
    serveStatic: false,
    secure: false,
    origin: "https://tasks.example.test",
    sendPasswordReset: mailer,
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const cookies = new Map();
  t.after(async () => {
    closeRealtime();
    await new Promise((resolve) => server.close(resolve));
    if (db.isOpen) db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  async function req(url, method = "GET", body, as = "owner") {
    const raw = body instanceof Blob;
    const response = await fetch(base + "/api" + url, {
      method,
      headers: {
        Origin: "https://tasks.example.test",
        ...(body
          ? { "Content-Type": raw ? body.type : "application/json" }
          : {}),
        ...(cookies.has(as) ? { Cookie: cookies.get(as) } : {}),
      },
      body: raw ? body : body ? JSON.stringify(body) : undefined,
    });
    const type = response.headers.get("content-type");
    const data = type?.startsWith("application/json")
      ? await response.json()
      : Buffer.from(await response.arrayBuffer());
    const cookie = response.headers.get("set-cookie");
    if (cookie) cookies.set(as, cookie.split(";")[0]);
    return { status: response.status, data, headers: response.headers };
  }
  async function ok(url, method = "GET", body, as = "owner") {
    const result = await req(url, method, body, as);
    assert.ok(
      result.status >= 200 && result.status < 300,
      `${method} ${url}: ${result.status} ${JSON.stringify(result.data)}`,
    );
    return result.data;
  }
  const owner = await ok("/setup", "POST", {
    name: "Test owner",
    email: "owner@example.test",
    password: "test-password-123",
    workspace: "Test workspace",
  });
  const workspace = (await ok("/workspaces"))[0];
  const project = await ok(`/workspaces/${workspace.id}/projects`, "POST", {
    name: "Test project",
    identifier: "TEST",
  });
  async function user(name, role) {
    const u = await ok("/admin/users", "POST", {
      name,
      email: `${name}@example.test`,
      password: "test-password-123",
      admin: false,
    });
    if (role)
      await ok(`/workspaces/${workspace.id}/members`, "POST", {
        email: u.email,
        role,
      });
    await ok(
      "/login",
      "POST",
      { email: u.email, password: "test-password-123" },
      name,
    );
    return u;
  }
  return {
    base,
    req,
    ok,
    db,
    database: path.join(dir, "db.sqlite"),
    owner,
    workspace,
    project,
    user,
  };
}

test("only the parent creator can add a subtask or move one under a different parent", async (t) => {
  const f = await fixture(t);
  const member = await f.user("subtaskmember", "member");
  await f.user("subtaskadmin", "admin");
  const tasks = `/projects/${f.project.id}/tasks`;
  const parent = await f.ok(
    tasks,
    "POST",
    { title: "Member parent" },
    "subtaskmember",
  );
  for (const actor of ["owner", "subtaskadmin"]) {
    const denied = await f.req(
      tasks,
      "POST",
      { title: "Unauthorized child", parent_id: parent.id },
      actor,
    );
    assert.equal(denied.status, 403);
    assert.match(denied.data.error, /parent task creator/);
  }
  const child = await f.ok(
    tasks,
    "POST",
    { title: "Authorized child", parent_id: parent.id },
    "subtaskmember",
  );
  assert.equal(child.parent_id, parent.id);
  const childUrl = `/tasks/${child.id}`;
  const changed = await f.ok(childUrl, "PUT", {
    ...child,
    title: "Existing child remains editable",
  });
  assert.equal(changed.parent_id, parent.id);
  const ownerParent = await f.ok(tasks, "POST", { title: "Owner parent" });
  assert.equal(
    (
      await f.req(
        childUrl,
        "PUT",
        {
          ...changed,
          parent_id: ownerParent.id,
        },
        "subtaskmember",
      )
    ).status,
    403,
  );
  const moved = await f.ok(childUrl, "PUT", {
    ...changed,
    parent_id: ownerParent.id,
  });
  assert.equal(moved.parent_id, ownerParent.id);

  // Simulate older data whose creator account is missing, in this isolated fixture.
  f.db.exec("PRAGMA foreign_keys=OFF");
  f.db
    .prepare("UPDATE tasks SET created_by=? WHERE id=? AND created_by=?")
    .run("unavailable", parent.id, member.id);
  f.db.exec("PRAGMA foreign_keys=ON");
  assert.equal(
    (
      await f.req(
        tasks,
        "POST",
        {
          title: "Creator missing",
          parent_id: parent.id,
        },
        "subtaskmember",
      )
    ).status,
    403,
  );
});

test("attachment previews require project access and only serve raster content inline", async (t) => {
  const f = await fixture(t);
  const viewer = await f.user("attachmentviewer", "viewer");
  await f.user("excludedviewer", "viewer");
  const projectUrl = `/projects/${f.project.id}`;
  const task = await f.ok(projectUrl + "/tasks", "POST", {
    title: "Attachment details",
  });
  const filesUrl = `/tasks/${task.id}/attachments`;
  const image = readFileSync(
    new URL("../public/icon-192.png", import.meta.url),
  );
  async function upload(name, bytes) {
    const response = await fetch(f.base + "/api" + filesUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/octet-stream",
        "X-File-Name": encodeURIComponent(name),
        Authorization: `Bearer ${token}`,
      },
      body: bytes,
    });
    assert.equal(response.status, 201);
    return (await response.json()).id;
  }
  const token = (
    await f.ok("/me/tokens", "POST", {
      name: "Attachment fixture",
      write: true,
    })
  ).token;
  const imageId = await upload("board.png", image);
  const textId = await upload(
    "looks-like-an-image.png",
    Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"),
  );
  await f.ok(projectUrl, "PUT", {
    ...f.project,
    archived: false,
    restricted: true,
    member_ids: [viewer.id],
  });
  const files = await f.ok(filesUrl, "GET", undefined, "attachmentviewer");
  assert.equal(
    files.find((file) => file.id === imageId).preview_type,
    "image/png",
  );
  assert.equal(files.find((file) => file.id === textId).preview_type, null);
  const previewUrl = `/attachments/${imageId}/preview`;
  const preview = await f.req(previewUrl, "GET", undefined, "attachmentviewer");
  assert.equal(preview.status, 200);
  assert.equal(preview.headers.get("content-type"), "image/png");
  assert.deepEqual(preview.data, image);
  assert.equal(
    (await f.req(previewUrl, "GET", undefined, "excludedviewer")).status,
    403,
  );
  assert.equal(
    (await f.req(previewUrl, "GET", undefined, "signed-out")).status,
    401,
  );
  assert.equal((await f.req(`/attachments/${textId}/preview`)).status, 415);
  const download = await f.req(`/attachments/${textId}`);
  assert.equal(download.status, 200);
  assert.match(download.headers.get("content-disposition"), /^attachment/);
});

test("restricted projects gate search, tasks, joining and existing assignments", async (t) => {
  const f = await fixture(t);
  const alice = await f.user("alice", "member");
  const bob = await f.user("bob", "member");
  const viewer = await f.user("view", "viewer");
  await f.user("manager", "admin");
  const projectUrl = `/projects/${f.project.id}`;
  const listUrl = `/workspaces/${f.workspace.id}/projects`;
  const task = await f.ok(projectUrl + "/tasks", "POST", {
    title: "Confidential deliverable",
    assignee_id: alice.id,
  });
  assert.equal(task.created_by, f.owner.id);
  assert.equal(task.created_by_name, f.owner.name);
  assert.match(task.created_at, /^\d{4}-\d{2}-\d{2}/);
  const taskUrl = `/tasks/${task.id}`;
  const joined = await f.ok(taskUrl + "/join", "POST", undefined, "bob");
  assert.equal(joined.assignee_id, alice.id);
  assert.deepEqual(joined.assignee_ids, [alice.id, bob.id]);
  assert.equal(
    (await f.ok(taskUrl + "/join", "POST", undefined, "bob")).version,
    joined.version,
  );
  assert.equal(
    (await f.req(projectUrl, "PATCH", { restricted: true }, "alice")).status,
    403,
  );
  const updated = await f.ok(
    projectUrl,
    "PATCH",
    {
      restricted: true,
      member_ids: [alice.id, viewer.id],
    },
    "manager",
  );
  assert.equal(updated.name, f.project.name);
  assert.deepEqual(
    updated.member_ids.toSorted(),
    [alice.id, viewer.id].toSorted(),
  );
  assert.deepEqual(await f.ok(listUrl, "GET", undefined, "bob"), []);
  assert.deepEqual(
    await f.ok("/search?q=Confidential", "GET", undefined, "bob"),
    [],
  );
  for (const url of [projectUrl + "/tasks", projectUrl + "/export", taskUrl])
    assert.equal((await f.req(url, "GET", undefined, "bob")).status, 403);
  assert.equal(
    (await f.req(taskUrl + "/join", "POST", undefined, "bob")).status,
    403,
  );
  assert.equal(
    (await f.req(taskUrl + "/join", "POST", undefined, "view")).status,
    403,
  );
  assert.equal(
    (
      await f.req(projectUrl + "/tasks", "POST", {
        title: "Invalid assignment",
        assignee_id: bob.id,
      })
    ).status,
    400,
  );
  assert.equal(
    (await f.ok(listUrl, "GET", undefined, "alice"))[0].restricted,
    true,
  );
  assert.deepEqual(
    (await f.ok(taskUrl, "GET", undefined, "view")).assignee_ids,
    [alice.id],
  );
});

test("profile photos can be replaced and removed and stay visible only to workspace peers", async (t) => {
  const f = await fixture(t);
  const peer = await f.user("peer", "member");
  await f.user("outsider");
  const bytes = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==",
    "base64",
  );
  const photo = new Blob([bytes], { type: "image/png" });
  const url = `/users/${peer.id}/photo`;
  const saved = await f.ok("/me/photo", "PUT", photo, "peer");
  assert.equal(
    (await f.ok("/me", "GET", undefined, "peer")).photo_revision,
    saved.photo_revision,
  );
  assert.deepEqual(await f.ok(url), bytes);
  assert.equal((await f.req(url, "GET", undefined, "outsider")).status, 404);
  assert.equal(
    (
      await f.req(
        "/me/photo",
        "PUT",
        new Blob(["text"], { type: "image/png" }),
        "peer",
      )
    ).status,
    400,
  );
  assert.notEqual(
    (await f.ok("/me/photo", "PUT", photo, "peer")).photo_revision,
    saved.photo_revision,
  );
  await f.ok("/me/photo", "DELETE", undefined, "peer");
  assert.equal((await f.req(url)).status, 404);
});

test("workspace administrators create ordinary accounts with atomic membership and no instance privileges", async (t) => {
  const f = await fixture(t);
  await f.user("manager", "admin");
  await f.user("writer", "member");
  await f.user("reader", "viewer");
  await f.user("outsider");
  const url = `/workspaces/${f.workspace.id}/members/create`;
  const body = {
    name: "New colleague",
    email: "NEW@example.test",
    password: "test-password-123",
    role: "viewer",
  };
  const token = await f.ok("/me/tokens", "POST", {
    name: "Admin test",
    write: true,
    admin: true,
  });
  assert.equal(
    (
      await fetch(f.base + "/api" + url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token.token}`,
          Origin: "https://tasks.example.test",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      })
    ).status,
    403,
  );
  for (const actor of ["writer", "reader", "outsider"])
    assert.equal((await f.req(url, "POST", body, actor)).status, 403);
  assert.equal(
    (await f.req(url, "POST", { ...body, admin: true }, "manager")).status,
    400,
  );
  assert.equal(
    (await f.req(url, "POST", { ...body, password: "short" }, "manager"))
      .status,
    400,
  );
  assert.equal(
    f.db
      .prepare("SELECT count(*) AS n FROM users WHERE email=?")
      .get("new@example.test").n,
    0,
  );
  const created = await f.ok(url, "POST", body, "manager");
  assert.equal(created.admin, 0);
  assert.equal(created.email, "new@example.test");
  assert.equal(created.role, "viewer");
  assert.equal(created.password, undefined);
  assert.equal((await f.req(url, "POST", body, "manager")).status, 409);
  assert.equal(
    f.db
      .prepare("SELECT count(*) AS n FROM users WHERE email=?")
      .get("new@example.test").n,
    1,
  );
  await f.ok(
    "/login",
    "POST",
    { email: created.email, password: body.password },
    "new",
  );
  const visible = await f.ok("/workspaces", "GET", undefined, "new");
  assert.equal(visible.length, 1);
  assert.equal(visible[0].id, f.workspace.id);
  assert.equal(visible[0].role, "viewer");
  assert.equal(
    (
      await f.req(
        `/projects/${f.project.id}/tasks`,
        "POST",
        { title: "Denied" },
        "new",
      )
    ).status,
    403,
  );
  // Roll back the account if membership insertion fails, without leaving an orphan login.
  f.db.exec(
    "CREATE TRIGGER reject_test_membership BEFORE INSERT ON members BEGIN SELECT RAISE(ABORT, 'test constraint'); END",
  );
  assert.equal(
    (
      await f.req(
        url,
        "POST",
        { ...body, email: "rollback@example.test" },
        "manager",
      )
    ).status,
    409,
  );
  assert.equal(
    f.db
      .prepare("SELECT count(*) AS n FROM users WHERE email=?")
      .get("rollback@example.test").n,
    0,
  );
});

test("v2 migration preserves populated work, sessions and references and can reopen twice", async (t) => {
  const f = await fixture(t);
  const sprint = await f.ok(`/projects/${f.project.id}/sprints`, "POST", {
    name: "Existing sprint",
    start_date: "2026-10-08",
    end_date: "2026-10-22",
  });
  const task = await f.ok(`/projects/${f.project.id}/tasks`, "POST", {
    title: "Existing task",
    sprint_id: sprint.id,
    labels: ["keep"],
    estimate: 3,
  });
  await f.ok(`/tasks/${task.id}/comments`, "POST", {
    body: "Existing discussion",
  });
  // Reconstruct the exact previous schema using a disposable, populated database.
  f.db.exec(
    "DROP INDEX task_recurrence_source; ALTER TABLE tasks DROP COLUMN label_colors; ALTER TABLE tasks DROP COLUMN recurrence_source_id; ALTER TABLE tasks DROP COLUMN recurrence; ALTER TABLE sprints DROP COLUMN capacity; DROP TABLE notifications; DROP TABLE password_resets; DROP TABLE sprint_history; PRAGMA user_version=2;",
  );
  const sessions = f.db.prepare("SELECT * FROM sessions").all();
  f.db.close();
  for (let attempt = 0; attempt < 2; attempt++) {
    const migrated = openDatabase(f.database);
    try {
      assert.equal(
        migrated.prepare("PRAGMA user_version").get().user_version,
        3,
      );
      const persisted = migrated
        .prepare("SELECT * FROM tasks WHERE id=?")
        .get(task.id);
      assert.equal(persisted.title, task.title);
      assert.equal(persisted.sprint_id, sprint.id);
      assert.equal(persisted.labels, '["keep"]');
      assert.equal(persisted.label_colors, "{}");
      assert.equal(persisted.recurrence, "none");
      assert.equal(
        migrated
          .prepare("SELECT capacity FROM sprints WHERE id=?")
          .get(sprint.id).capacity,
        0,
      );
      assert.equal(
        migrated
          .prepare("SELECT body FROM comments WHERE task_id=?")
          .get(task.id).body,
        "Existing discussion",
      );
      assert.deepEqual(
        migrated.prepare("SELECT * FROM sessions").all(),
        sessions,
      );
      assert.deepEqual(migrated.prepare("PRAGMA foreign_key_check").all(), []);
    } finally {
      migrated.close();
    }
  }
});

test("slow or failed reset delivery does not delay the generic response or keep invalid tokens", async (t) => {
  let rejectDelivery;
  const delivery = new Promise((_resolve, reject) => {
    rejectDelivery = reject;
  });
  const f = await fixture(t, () => delivery);
  await f.ok(
    "/password/forgot",
    "POST",
    { email: "owner@example.test" },
    "anonymous",
  );
  assert.equal(
    f.db.prepare("SELECT COUNT(*) AS count FROM password_resets").get().count,
    1,
  );
  rejectDelivery(new Error("Test mail delivery failure"));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(
    f.db.prepare("SELECT COUNT(*) AS count FROM password_resets").get().count,
    0,
  );
});

test("global search respects membership and searches tasks, projects, sprints and pages", async (t) => {
  const f = await fixture(t);
  await f.user("member", "member");
  const item = await f.ok(`/projects/${f.project.id}/tasks`, "POST", {
    title: "Visible orbit work",
  });
  await f.ok(`/projects/${f.project.id}/pages`, "POST", {
    title: "Orbit notes",
    body: "Visible details",
  });
  await f.ok(`/projects/${f.project.id}/sprints`, "POST", {
    name: "Orbit sprint",
    start_date: "2026-10-08",
    end_date: "2026-10-22",
  });
  const other = await f.ok("/workspaces", "POST", {
    name: "Private workspace",
  });
  const privateProject = await f.ok(
    `/workspaces/${other.id}/projects`,
    "POST",
    { name: "Secret project", identifier: "SECRET" },
  );
  await f.ok(`/projects/${privateProject.id}/tasks`, "POST", {
    title: "Secret orbit work",
  });
  const rows = await f.ok("/search?q=orbit", "GET", undefined, "member");
  assert.deepEqual(
    new Set(rows.map((r) => r.kind)),
    new Set(["task", "page", "sprint"]),
  );
  assert.ok(rows.some((r) => r.id === item.id));
  assert.ok(rows.every((r) => r.workspace_id === f.workspace.id));
  const persian = await f.ok(`/projects/${f.project.id}/tasks`, "POST", {
    title: "پیگیری کیفیت نرم‌افزار",
  });
  for (const query of [
    "كيفيت نرم افزار",
    `test-${String(persian.number).replace(/\d/g, (digit) => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)])}`,
  ]) {
    const matches = await f.ok(
      `/search?q=${encodeURIComponent(query)}`,
      "GET",
      undefined,
      "member",
    );
    assert.ok(matches.some((row) => row.id === persian.id));
  }
  assert.equal(
    (await f.ok("/search?q=SECRET", "GET", undefined, "member")).length,
    0,
  );
  assert.equal(
    (await f.ok("/search?q=TEST", "GET", undefined, "member")).some(
      (r) => r.kind === "project",
    ),
    true,
  );
  await f.ok(
    `/workspaces/${f.workspace.id}/members/${(await f.ok(`/workspaces/${f.workspace.id}/members`)).find((u) => u.email === "member@example.test").id}`,
    "DELETE",
  );
  assert.deepEqual(
    await f.ok("/search?q=orbit", "GET", undefined, "member"),
    [],
  );
});

test("completion creates one calendar-safe recurring occurrence and stale edits cannot duplicate it", async (t) => {
  const f = await fixture(t);
  assert.equal(nextDueDate("2026-01-31", "monthly"), "2026-02-28");
  assert.equal(nextDueDate("2028-01-31", "monthly"), "2028-02-29");
  assert.equal(nextDueDate("2026-12-30", "weekly"), "2027-01-06");
  assert.equal(
    (
      await f.req(`/projects/${f.project.id}/tasks`, "POST", {
        title: "Missing deadline",
        recurrence: "weekly",
      })
    ).status,
    400,
  );
  const first = await f.ok(`/projects/${f.project.id}/tasks`, "POST", {
    title: "Monthly review",
    recurrence: "monthly",
    due_date: "2026-01-31",
    estimate: 3,
  });
  const done = await f.ok(`/tasks/${first.id}`, "PUT", {
    ...first,
    status: "done",
  });
  let rows = await f.ok(`/projects/${f.project.id}/tasks`);
  assert.equal(rows.length, 2);
  const next = rows.find((r) => r.id !== first.id);
  assert.equal(next.due_date, "2026-02-28");
  assert.equal(next.status, "todo");
  assert.equal(next.recurrence_source_id, first.id);
  assert.equal(
    (await f.req(`/tasks/${first.id}`, "PUT", { ...first, status: "done" }))
      .status,
    409,
  );
  const reopened = await f.ok(`/tasks/${first.id}`, "PUT", {
    ...done,
    status: "todo",
  });
  await f.ok(`/tasks/${first.id}`, "PUT", { ...reopened, status: "done" });
  assert.equal((await f.ok(`/projects/${f.project.id}/tasks`)).length, 2);
  await f.ok(`/tasks/${next.id}`, "PUT", { ...next, status: "done" });
  rows = await f.ok(`/projects/${f.project.id}/tasks`);
  assert.equal(rows.length, 3);
});

test("task label colors survive legacy edits, recurrence and project export/import", async (t) => {
  const f = await fixture(t);
  const tasksUrl = `/projects/${f.project.id}/tasks`;
  const oldTask = await f.ok(tasksUrl, "POST", {
    title: "Legacy task",
    labels: ["old"],
  });
  assert.deepEqual(oldTask.label_colors, {});
  const created = await f.ok(tasksUrl, "POST", {
    title: "Colored recurring task",
    labels: ["design", "backend"],
    label_colors: { design: "#fabc12", backend: "#123456", stray: "#ffffff" },
    recurrence: "weekly",
    due_date: "2026-12-01",
  });
  assert.deepEqual(created.label_colors, {
    design: "#fabc12",
    backend: "#123456",
  });
  assert.equal(
    (
      await f.req(`/tasks/${created.id}`, "PUT", {
        ...created,
        label_colors: { design: "url(javascript:bad)" },
      })
    ).status,
    400,
  );
  const edited = await f.ok(`/tasks/${created.id}`, "PUT", {
    ...created,
    label_colors: { design: "#abcdef", backend: "#654321" },
  });
  const { label_colors: omitted, ...legacyPayload } = edited;
  const legacyEdit = await f.ok(`/tasks/${created.id}`, "PUT", {
    ...legacyPayload,
    labels: ["design"],
    status: "done",
  });
  assert.deepEqual(legacyEdit.label_colors, { design: "#abcdef" });
  assert.equal(
    (
      await f.req(`/tasks/${created.id}`, "PUT", {
        ...edited,
        label_colors: { design: "#000000" },
      })
    ).status,
    409,
  );
  const rows = await f.ok(tasksUrl);
  assert.deepEqual(
    rows.find((row) => row.recurrence_source_id === created.id).label_colors,
    { design: "#abcdef" },
  );
  await f.ok(`/projects/${f.project.id}/tasks/bulk`, "POST", {
    tasks: [{ id: created.id, version: legacyEdit.version }],
    changes: { priority: "high" },
  });
  assert.deepEqual((await f.ok(`/tasks/${created.id}`)).label_colors, {
    design: "#abcdef",
  });
  const exported = await f.ok(`/projects/${f.project.id}/export`);
  await f.ok(`/projects/${f.project.id}/import`, "POST", {
    format: "json",
    content: JSON.stringify(exported),
  });
  const imported = (await f.ok(tasksUrl)).filter(
    (row) => row.title === "Colored recurring task" && row.id !== created.id,
  );
  assert.ok(imported.length >= 2);
  assert.ok(imported.every((row) => row.label_colors.design === "#abcdef"));
  for (const task of exported.tasks) delete task.label_colors;
  await f.ok(`/projects/${f.project.id}/import`, "POST", {
    format: "json",
    content: JSON.stringify(exported),
  });
  assert.ok(
    (await f.ok(tasksUrl)).some(
      (row) =>
        row.title === "Colored recurring task" &&
        !Object.keys(row.label_colors).length,
    ),
  );
});

test("bulk edits enforce roles, project boundaries and all-or-nothing optimistic locking", async (t) => {
  const f = await fixture(t);
  await f.user("viewer", "viewer");
  const a = await f.ok(`/projects/${f.project.id}/tasks`, "POST", {
    title: "One",
    status: "review",
    priority: "high",
  });
  const b = await f.ok(`/projects/${f.project.id}/tasks`, "POST", {
    title: "Two",
    status: "doing",
  });
  const body = {
    tasks: [
      { id: a.id, version: 0 },
      { id: b.id, version: 0 },
    ],
    changes: { priority: "urgent" },
  };
  assert.equal(
    (
      await f.req(
        `/projects/${f.project.id}/tasks/bulk`,
        "POST",
        body,
        "viewer",
      )
    ).status,
    403,
  );
  await f.ok(`/tasks/${b.id}`, "PUT", { ...b, title: "Changed concurrently" });
  assert.equal(
    (await f.req(`/projects/${f.project.id}/tasks/bulk`, "POST", body)).status,
    409,
  );
  const unchanged = await f.ok(`/tasks/${a.id}`);
  assert.equal(unchanged.priority, "high");
  assert.equal(unchanged.version, 0);
  body.tasks[1].version = 1;
  await f.ok(`/projects/${f.project.id}/tasks/bulk`, "POST", body);
  const changed = await f.ok(`/tasks/${a.id}`);
  assert.equal(changed.priority, "urgent");
  assert.equal(changed.status, "review");
  const other = await f.ok(`/workspaces/${f.workspace.id}/projects`, "POST", {
    name: "Other",
    identifier: "OTHER",
  });
  const foreign = await f.ok(`/projects/${other.id}/tasks`, "POST", {
    title: "Foreign",
  });
  assert.equal(
    (
      await f.req(`/projects/${f.project.id}/tasks/bulk`, "POST", {
        tasks: [
          { id: a.id, version: changed.version },
          { id: foreign.id, version: 0 },
        ],
        changes: { status: "done" },
      })
    ).status,
    400,
  );
  assert.equal((await f.ok(`/tasks/${a.id}`)).status, "review");
});

test("inbox ownership, assignment, discussion, due deduplication and access revocation", async (t) => {
  const f = await fixture(t);
  const member = await f.user("member", "member");
  const item = await f.ok(`/projects/${f.project.id}/tasks`, "POST", {
    title: "Assigned work",
    assignee_id: member.id,
    due_date: "2020-01-01",
  });
  const first = await f.ok("/notifications", "GET", undefined, "member");
  assert.equal(first.unread, 2);
  assert.deepEqual(
    new Set(first.items.map((r) => r.kind)),
    new Set(["assigned", "overdue"]),
  );
  assert.equal(
    (await f.ok("/notifications", "GET", undefined, "member")).items.length,
    2,
  );
  await f.ok(`/tasks/${item.id}/comments`, "POST", { body: "Please review" });
  const withComment = await f.ok("/notifications", "GET", undefined, "member");
  assert.equal(withComment.unread, 3);
  await f.ok(`/notifications/${withComment.items[0].id}/read`, "POST");
  assert.equal(
    (await f.ok("/notifications", "GET", undefined, "member")).unread,
    3,
  );
  await f.ok("/notifications/read", "POST", undefined, "member");
  assert.equal(
    (await f.ok("/notifications", "GET", undefined, "member")).unread,
    0,
  );
  await f.ok(`/workspaces/${f.workspace.id}/members/${member.id}`, "DELETE");
  assert.deepEqual(
    (await f.ok("/notifications", "GET", undefined, "member")).items,
    [],
  );
});

test("templates are localized; project imports remap references, preserve old work and roll back invalid files", async (t) => {
  const f = await fixture(t);
  const p = await f.ok(`/workspaces/${f.workspace.id}/projects`, "POST", {
    name: "Template",
    identifier: "TPL",
    template: "operations",
    locale: "fa",
  });
  assert.equal((await f.ok(`/projects/${p.id}/tasks`)).length, 4);
  assert.match((await f.ok(`/projects/${p.id}/tasks`))[0].title, /هفتگی/);
  const sprint = await f.ok(`/projects/${p.id}/sprints`, "POST", {
    name: "Imported sprint",
    start_date: "2026-10-08",
    end_date: "2026-10-22",
    status: "active",
    capacity: 20,
  });
  const parent = await f.ok(`/projects/${p.id}/tasks`, "POST", {
    title: "Parent",
    sprint_id: sprint.id,
  });
  await f.ok(`/projects/${p.id}/tasks`, "POST", {
    title: "Child",
    parent_id: parent.id,
    sprint_id: sprint.id,
  });
  await f.ok(`/projects/${p.id}/pages`, "POST", {
    title: "Notes",
    body: "Keep this content",
  });
  const exported = await f.ok(`/projects/${p.id}/export`);
  assert.equal(exported.schema, "taskorbit-project");
  assert.equal(exported.users, undefined);
  assert.equal(exported.sessions, undefined);
  const existing = await f.ok(`/projects/${f.project.id}/tasks`, "POST", {
    title: "Keep existing",
  });
  const imported = await f.ok(`/projects/${f.project.id}/import`, "POST", {
    format: "json",
    content: JSON.stringify(exported),
  });
  assert.equal(imported.tasks, 6);
  assert.equal(imported.pages, 1);
  const rows = await f.ok(`/projects/${f.project.id}/tasks`);
  assert.equal(rows.length, 7);
  assert.ok(rows.some((r) => r.id === existing.id));
  const importedParent = rows.find((r) => r.title === "Parent");
  assert.notEqual(importedParent.id, parent.id);
  assert.equal(
    rows.find((r) => r.title === "Child").parent_id,
    importedParent.id,
  );
  assert.equal(
    (await f.ok(`/projects/${f.project.id}/sprints`))[0].status,
    "planned",
  );
  const invalid = structuredClone(exported);
  invalid.tasks[1].title = "";
  assert.equal(
    (
      await f.req(`/projects/${f.project.id}/import`, "POST", {
        format: "json",
        content: JSON.stringify(invalid),
      })
    ).status,
    400,
  );
  assert.equal((await f.ok(`/projects/${f.project.id}/tasks`)).length, 7);
  assert.equal((await f.ok(`/projects/${f.project.id}/sprints`)).length, 1);
  invalid.tasks[0].parent_id = invalid.tasks[0].id;
  assert.equal(
    (
      await f.req(`/projects/${f.project.id}/import`, "POST", {
        format: "json",
        content: JSON.stringify(invalid),
      })
    ).status,
    400,
  );
  await f.user("member", "member");
  assert.equal(
    (
      await f.req(
        `/projects/${f.project.id}/import`,
        "POST",
        { format: "json", content: JSON.stringify(exported) },
        "member",
      )
    ).status,
    403,
  );
});

test("CSV migration parses quoted multilingual rows and rejects malformed or invalid data atomically", async (t) => {
  const f = await fixture(t);
  const csv =
    '\uFEFFSummary,description,status,priority,due_date,estimate,labels\r\n"مرور, هفتگی","Line one\nLine ""two""",In Progress,High,2026-10-15,3,team;ops\r\n';
  assert.equal(parseCsv(csv)[1][1], 'Line one\nLine "two"');
  const result = await f.ok(`/projects/${f.project.id}/import`, "POST", {
    format: "csv",
    content: csv,
  });
  assert.equal(result.tasks, 1);
  const rows = await f.ok(`/projects/${f.project.id}/tasks`);
  assert.equal(rows[0].status, "doing");
  assert.equal(rows[0].estimate, 3);
  assert.deepEqual(rows[0].labels, ["team", "ops"]);
  for (const content of [
    'title\n"unterminated',
    "wrong\nvalue",
    "title,status\nvalid,todo\ninvalid,unknown",
    "title,due_date\nInvalid,2026-02-30",
  ]) {
    assert.equal(
      (
        await f.req(`/projects/${f.project.id}/import`, "POST", {
          format: "csv",
          content,
        })
      ).status,
      400,
    );
    assert.equal((await f.ok(`/projects/${f.project.id}/tasks`)).length, 1);
  }
});

test("capacity and daily remaining-work snapshots include unassigned effort and stay project-scoped", async (t) => {
  const f = await fixture(t);
  await f.user("outsider");
  const sprint = await f.ok(`/projects/${f.project.id}/sprints`, "POST", {
    name: "Capacity sprint",
    start_date: "2026-10-08",
    end_date: "2026-10-22",
    capacity: 5,
  });
  const a = await f.ok(`/projects/${f.project.id}/tasks`, "POST", {
    title: "Delivery",
    sprint_id: sprint.id,
    estimate: 3,
    assignee_id: f.owner.id,
  });
  await f.ok(`/projects/${f.project.id}/tasks`, "POST", {
    title: "Unassigned",
    sprint_id: sprint.id,
    estimate: 4,
  });
  await f.ok(`/tasks/${a.id}`, "PUT", { ...a, status: "done" });
  const report = await f.ok(`/sprints/${sprint.id}/report`);
  assert.equal(report.sprint.capacity, 5);
  assert.equal(report.total_points, 7);
  assert.equal(report.completed_points, 3);
  assert.equal(report.remaining_points, 4);
  assert.equal(report.workload.find((r) => r.assignee_id === null).points, 4);
  assert.equal(report.history.length, 1);
  assert.equal(report.history[0].remaining_points, 4);
  assert.equal(
    (await f.req(`/sprints/${sprint.id}/report`, "GET", undefined, "outsider"))
      .status,
    403,
  );
});

test("email recovery is generic, token hashes expire, successful reset revokes sessions and API tokens", async (t) => {
  const mail = [];
  const f = await fixture(t, async (message) => {
    mail.push(message);
  });
  assert.equal((await f.ok("/auth-options")).password_reset, true);
  await f.ok("/me/tokens", "POST", { name: "Test credential", days: 30 });
  const missing = await f.ok(
    "/password/forgot",
    "POST",
    { email: "missing@example.test" },
    "anonymous",
  );
  const existing = await f.ok(
    "/password/forgot",
    "POST",
    { email: "owner@example.test", locale: "fa" },
    "anonymous",
  );
  assert.deepEqual(existing, missing);
  assert.equal(mail.length, 1);
  const token = new URL(mail[0].url).searchParams.get("reset");
  assert.equal(new URL(mail[0].url).origin, "https://tasks.example.test");
  assert.ok(
    !f.db
      .prepare("SELECT * FROM password_resets")
      .all()
      .some((r) => JSON.stringify(r).includes(token)),
  );
  f.db.prepare("UPDATE password_resets SET expires=0").run();
  assert.equal(
    (
      await f.req(
        "/password/reset",
        "POST",
        { token, password: "new-test-password-123" },
        "anonymous",
      )
    ).status,
    400,
  );
  await f.ok(
    "/password/forgot",
    "POST",
    { email: "owner@example.test" },
    "anonymous",
  );
  const valid = new URL(mail[1].url).searchParams.get("reset");
  await f.ok(
    "/password/reset",
    "POST",
    { token: valid, password: "new-test-password-123" },
    "anonymous",
  );
  assert.equal((await f.req("/me")).status, 401);
  assert.equal(
    f.db.prepare("SELECT COUNT(*) AS count FROM api_tokens").get().count,
    0,
  );
  assert.equal(
    (
      await f.req(
        "/password/reset",
        "POST",
        { token: valid, password: "another-test-password" },
        "anonymous",
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await f.req(
        "/login",
        "POST",
        { email: "owner@example.test", password: "test-password-123" },
        "anonymous",
      )
    ).status,
    401,
  );
  assert.equal(
    (
      await f.req(
        "/login",
        "POST",
        { email: "owner@example.test", password: "new-test-password-123" },
        "anonymous",
      )
    ).status,
    200,
  );
});

test("unconfigured recovery offers administrator assistance and never exposes a reset token", async (t) => {
  const f = await fixture(t);
  assert.equal((await f.ok("/auth-options")).password_reset, false);
  const result = await f.req(
    "/password/forgot",
    "POST",
    { email: "owner@example.test" },
    "anonymous",
  );
  assert.equal(result.status, 503);
  assert.equal(result.data.token, undefined);
});
