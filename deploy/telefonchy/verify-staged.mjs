// Run ONLY inside the disposable probe container, never the live deployment.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, randomUUID, createHash, scryptSync } from 'node:crypto';
import { writeFileSync } from 'node:fs';
assert.equal(process.env.TASKORBIT_DISPOSABLE_PROBE, '1');
const db = new DatabaseSync('/data/taskorbit.sqlite');
const base = 'http://127.0.0.1:4310';
const project = db.prepare('SELECT p.*,t.id task_id FROM projects p JOIN tasks t ON t.project_id=p.id LIMIT 1').get();
assert.ok(project);
function identity(admin) {
  const id = randomUUID(), token = randomBytes(32).toString('hex'), salt = randomBytes(16).toString('hex');
  db.prepare('INSERT INTO users(id,name,email,password,admin) VALUES(?,?,?,?,?)').run(id, 'Deployment QA', `${id}@example.invalid`, salt+':'+scryptSync('fixture-password',salt,64).toString('hex'), admin?1:0);
  db.prepare('INSERT INTO members(workspace_id,user_id,role) VALUES(?,?,?)').run(project.workspace_id,id,admin?'admin':'member');
  db.prepare('INSERT INTO sessions(token,user_id,expires) VALUES(?,?,?)').run(createHash('sha256').update(token).digest('hex'),id,Date.now()+3600000);
  return { id, token };
}
const admin=identity(true), member=identity(false);
async function get(path, user) {
  return fetch(base+path,{headers:user?{Cookie:`taskorbit_session=${user.token}`}:{}});
}
assert.equal((await get('/migration')).status,401);
assert.equal((await get('/api/workspaces')).status,401);
assert.equal((await get('/migration',admin)).status,200);
const files=db.prepare('SELECT id,sha256 FROM plane_migration_files').all();
for(const file of files){
  const response=await get('/migration/files/'+file.id,admin);
  assert.equal(response.status,200);
  assert.equal(createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex'),file.sha256);
}
db.prepare('UPDATE projects SET restricted=1 WHERE id=?').run(project.id);
assert.equal((await get('/api/projects/'+project.id+'/tasks',member)).status,403);
assert.equal((await get('/migration/resolve?id='+project.task_id,member)).status,403);
assert.equal((await get('/migration/resolve?id='+project.task_id,admin)).status,200);
db.prepare('INSERT INTO project_members(project_id,user_id) VALUES(?,?)').run(project.id,member.id);
assert.equal((await get('/api/projects/'+project.id+'/tasks',member)).status,200);
assert.equal((await get('/migration/resolve?id='+project.task_id,member)).status,200);
db.prepare('UPDATE projects SET restricted=? WHERE id=?').run(project.restricted,project.id);
const health=await (await get('/api/health')).json();assert.equal(health.version,'0.3.0');
writeFileSync('/data/probe-session.json',JSON.stringify({token:admin.token,origin:'http://127.0.0.1:14310'}),{mode:0o600});
console.log(JSON.stringify({version:health.version,archive_files_verified:files.length,restricted_project_and_archive_permissions:'pass',probe_only:true}));
db.close();
