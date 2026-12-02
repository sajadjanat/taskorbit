// Runs only inside an isolated Docker fixture, with disposable named volumes.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { dockerClient } from "../server/docker.mjs";
import { UpgradeEngine } from "../server/upgrade-engine.mjs";
import { upgradeStorage } from "../server/upgrade-storage.mjs";
import { pbkdf2Sync, createHash } from "node:crypto";
const instance = process.env.TEST_INSTANCE;
const dockerRequest = dockerClient();
assert.match(instance, /^taskorbit-test-[a-f0-9-]+$/);
const health = async () => {
  const r = await fetch("http://taskorbit:4310/api/health", {
    signal: AbortSignal.timeout(3000),
  });
  assert.ok(r.ok);
  return r.json();
};
for (let i = 0; i < 30; i++) {
  try {
    if ((await health()).status === "ok") break;
  } catch {}
  await new Promise((r) => setTimeout(r, 500));
}
assert.equal((await health()).version, "1.0.0");
const setup = await fetch("http://taskorbit:4310/api/setup", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    name: "Fixture admin",
    email: "fixture@example.test",
    password: "fixture-password-123",
    workspace: "Fixture workspace",
  }),
});
assert.equal(setup.status, 201);
const cookie = setup.headers.get("set-cookie").split(";")[0];
const beforeDb = new DatabaseSync("/data/taskorbit.sqlite");
const user = beforeDb.prepare("SELECT id,password FROM users").get();
const legacyPassword = "fixture-legacy-password";
const legacyHash = `pbkdf2_sha256$1000$fixture$${pbkdf2Sync(legacyPassword, "fixture", 1000, 32, "sha256").toString("base64")}`;
const legacyCookie = "fixture-existing-legacy-session";
beforeDb
  .prepare(
    "INSERT INTO users(id,name,email,password) VALUES('legacy-user','Legacy fixture','legacy@example.test',?)",
  )
  .run(legacyHash);
beforeDb
  .prepare("INSERT INTO sessions VALUES(?,'legacy-user',?)")
  .run(
    createHash("sha256").update(legacyCookie).digest("hex"),
    Date.now() + 3600000,
  );
beforeDb.exec(`CREATE TABLE plane_migration_report(id INTEGER PRIMARY KEY,payload TEXT);
 CREATE TABLE plane_migration_records(table_name TEXT,source_id TEXT,source_deleted INTEGER,payload TEXT);
 CREATE TABLE plane_migration_files(id TEXT,filename TEXT,content BLOB,sha256 TEXT,source_key TEXT);
 INSERT INTO plane_migration_report VALUES(1,'{"source_active_tasks":0,"source_deleted_tasks":0,"projects":0}');`);
beforeDb
  .prepare(
    "INSERT INTO plane_migration_files VALUES('fixture','fixture.txt',?,'unused','fixture')",
  )
  .run(Buffer.from("retained archive"));
beforeDb.close();
const storage = upgradeStorage({ dataVolume: process.env.TEST_DATA_VOLUME });
const failure = process.env.TEST_FAILURE === "1";
let mutated = false;
const engine = new UpgradeEngine({
  instance,
  storage,
  attempts: 4,
  sleep: (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 500))),
  checkRelease: async () => ({ version: "2.0.0" }),
  // The fixture prebuilds a local candidate, avoiding any production pull or tag mutation.
  docker: (method, url, body) =>
    url.startsWith("/images/create?")
      ? Promise.resolve({})
      : dockerRequest(method, url, body),
  health: async () => {
    const result = await health();
    if (failure && result.version === "2.0.0") {
      if (!mutated) {
        const db = new DatabaseSync("/data/taskorbit.sqlite");
        db.exec("CREATE TABLE failed_migration(value TEXT)");
        db.close();
        mutated = true;
      }
      return { ...result, status: "unhealthy" };
    }
    return result;
  },
});
await engine.start({ version: "2.0.0", from: "1.0.0" });
await engine.completion;
assert.equal(engine.job.state, failure ? "failed" : "complete");
assert.equal((await health()).version, failure ? "1.0.0" : "2.0.0");
assert.equal(engine.job.backup_ready, true);
if (failure) {
  assert.equal(mutated, true);
  assert.equal(engine.job.rolled_back, true);
}
const afterDb = new DatabaseSync("/data/taskorbit.sqlite");
assert.deepEqual(
  afterDb.prepare("SELECT id,password FROM users WHERE id=?").get(user.id),
  user,
);
assert.equal(
  afterDb.prepare("SELECT password FROM users WHERE id='legacy-user'").get()
    .password,
  legacyHash,
);
assert.equal(
  afterDb
    .prepare("SELECT name FROM sqlite_master WHERE name='failed_migration'")
    .get(),
  undefined,
);
afterDb.close();
const me = await fetch("http://taskorbit:4310/api/me", {
  headers: { Cookie: cookie },
});
assert.equal(me.status, 200);
const legacyMe = await fetch("http://taskorbit:4310/api/me", {
  headers: { Cookie: "taskorbit_session=" + legacyCookie },
});
assert.equal(legacyMe.status, 200);
assert.equal((await fetch("http://taskorbit:4310/migration")).status, 401);
const archive = await fetch("http://taskorbit:4310/migration/files/fixture", {
  headers: { Cookie: cookie },
});
assert.equal(archive.status, 200);
assert.equal(await archive.text(), "retained archive");
const legacyLogin = await fetch("http://taskorbit:4310/api/login", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    email: "legacy@example.test",
    password: legacyPassword,
  }),
});
assert.equal(legacyLogin.status, 200);
await legacyLogin.arrayBuffer();
const convertedDb = new DatabaseSync("/data/taskorbit.sqlite");
assert.ok(
  !convertedDb
    .prepare("SELECT password FROM users WHERE id='legacy-user'")
    .get()
    .password.startsWith("pbkdf2_sha256$"),
);
convertedDb.close();
// Start the real authenticated agent against the completed fixture journal.
const agent = await dockerRequest(
  "POST",
  "/containers/create?name=" + instance + "-agent",
  {
    Image: "taskorbit:test",
    User: "0:0",
    Cmd: ["node", "server/update-agent.mjs"],
    Env: ["TASKORBIT_INSTANCE=" + instance],
    Labels: { "io.taskorbit.instance": instance },
    HostConfig: {
      Binds: [
        process.env.TEST_DATA_VOLUME + ":/data",
        process.env.TEST_UPDATE_VOLUME + ":/updates",
        "/var/run/docker.sock:/var/run/docker.sock",
      ],
    },
    NetworkingConfig: {
      EndpointsConfig: { [instance]: { Aliases: ["updater"] } },
    },
  },
);
await dockerRequest("POST", `/containers/${agent.Id}/start`);
let agentReady = false;
for (let i = 0; i < 30; i++) {
  try {
    const r = await fetch("http://updater:4311/status");
    if (r.status === 401) {
      agentReady = true;
      break;
    }
  } catch {}
  await new Promise((r) => setTimeout(r, 500));
}
assert.equal(agentReady, true);
const status = await fetch("http://updater:4311/status", {
  headers: { Authorization: "Bearer " + storage.token },
});
assert.equal(status.status, 200);
const text = await status.text();
assert.equal(JSON.parse(text).state, engine.job.state);
assert.equal(text.includes(storage.token), false);
assert.equal(text.includes("HostConfig"), false);
console.log(
  failure
    ? "Docker rollback restored original version, user, session and database schema"
    : "Docker upgrade preserved user, session and named database volume",
);
