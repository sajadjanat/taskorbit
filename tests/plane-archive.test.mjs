import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import { createApp, hashPassword } from "../server/app.mjs";
import { openDatabase } from "../server/db.mjs";

test("native archive retains session authentication, files and restricted project access", async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "taskorbit-plane-"));
  const file = path.join(dir, "test.sqlite"),
    db = openDatabase(file);
  db.exec(`CREATE TABLE plane_migration_report(id INTEGER PRIMARY KEY,payload TEXT);
    CREATE TABLE plane_migration_records(table_name TEXT,source_id TEXT,source_deleted INTEGER,payload TEXT);
    CREATE TABLE plane_migration_files(id TEXT,filename TEXT,content BLOB,sha256 TEXT,source_key TEXT);`);
  db.prepare("INSERT INTO plane_migration_report VALUES(1,?)").run(
    JSON.stringify({
      source_active_tasks: 1,
      source_deleted_tasks: 0,
      projects: 1,
    }),
  );
  const admin = randomUUID(),
    member = randomUUID(),
    wid = randomUUID(),
    pid = randomUUID(),
    tid = randomUUID();
  const tokens = new Map();
  for (const [id, manager] of [
    [admin, 1],
    [member, 0],
  ]) {
    const cookie = randomBytes(32).toString("hex");
    tokens.set(id, cookie);
    db.prepare(
      "INSERT INTO users(id,name,email,password,admin) VALUES(?,?,?,?,?)",
    ).run(
      id,
      "<fixture>",
      id + "@example.test",
      hashPassword("fixture-password"),
      manager,
    );
    db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(
      createHash("sha256").update(cookie).digest("hex"),
      id,
      Date.now() + 60000,
    );
  }
  db.prepare("INSERT INTO workspaces(id,name) VALUES(?,?)").run(wid, "Fixture");
  for (const id of [admin, member])
    db.prepare("INSERT INTO members VALUES(?,?,?)").run(wid, id, "member");
  db.prepare(
    "INSERT INTO projects(id,workspace_id,name,identifier,restricted) VALUES(?,?,?,?,1)",
  ).run(pid, wid, "Fixture", "FIX");
  db.prepare(
    "INSERT INTO tasks(id,project_id,number,title,status,priority,created_by) VALUES(?,?,1,?,'todo','none',?)",
  ).run(tid, pid, "<task>", admin);
  db.prepare(
    "INSERT INTO comments(id,task_id,user_id,body) VALUES(?,?,?,?)",
  ).run(randomUUID(), tid, admin, "<comment>");
  db.prepare(
    "INSERT INTO plane_migration_files VALUES('file','fixture.txt',?,'unused','fixture')",
  ).run(Buffer.from("retained file"));
  db.close();
  const service = createApp({
    database: file,
    secure: false,
    serveStatic: false,
  });
  const server = service.app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(async () => {
    service.closeRealtime();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    service.db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = (route, id) =>
    fetch(base + route, {
      headers: id ? { Cookie: `taskorbit_session=${tokens.get(id)}` } : {},
    });
  assert.deepEqual((await (await get("/api/health")).json()).capabilities, [
    "legacy-password-pbkdf2",
    "plane-archive-v1",
  ]);
  assert.equal((await get("/migration")).status, 401);
  assert.equal((await get("/migration", member)).status, 403);
  assert.equal((await get(`/migration/resolve?id=${tid}`, member)).status, 403);
  const detail = await get(`/migration/resolve?id=${tid}`, admin);
  assert.equal(detail.status, 200);
  const html = await detail.text();
  assert.ok(html.includes("&lt;comment&gt;"));
  assert.ok(!html.includes("<comment>"));
  service.db
    .prepare("INSERT INTO project_members VALUES(?,?)")
    .run(pid, member);
  assert.equal((await get(`/migration/resolve?id=${tid}`, member)).status, 200);
  assert.equal(
    await (await get("/migration/files/file", admin)).text(),
    "retained file",
  );
  assert.equal((await get("/migration/files/file", member)).status, 403);
});

test("proxy trust only accepts one explicit IP address", () => {
  assert.throws(
    () => createApp({ database: ":memory:", trustedProxy: "true" }),
    /single trusted proxy IP/,
  );
  assert.throws(
    () => createApp({ database: ":memory:", trustedProxy: "0.0.0.0\/0" }),
    /single trusted proxy IP/,
  );
});
