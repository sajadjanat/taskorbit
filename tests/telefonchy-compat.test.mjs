import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { pbkdf2Sync, randomUUID } from 'node:crypto';
import { legacyCompatibleServer } from '../deploy/telefonchy/build-compat.mjs';

test('Telefonchy legacy password login upgrades once and preserves user identity', { timeout: 15000 }, async t => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const modulePath = path.join(root, 'server', `.telefonchy-test-${randomUUID()}.mjs`);
  const directory = mkdtempSync(path.join(tmpdir(), 'taskorbit-legacy-'));
  writeFileSync(modulePath, legacyCompatibleServer(readFileSync(path.join(root, 'server/app.mjs'), 'utf8')));
  let cleanupApp;
  t.after(async () => {
    if (cleanupApp) await cleanupApp();
    rmSync(modulePath, { force: true });
    rmSync(directory, { recursive: true, force: true });
  });
  const { createApp, verify } = await import(pathToFileURL(modulePath));
  const password = 'legacy-test-password';
  const stored = `pbkdf2_sha256$1000$test-salt$${pbkdf2Sync(password, 'test-salt', 1000, 32, 'sha256').toString('base64')}`;
  assert.equal(verify(password, stored), true);
  assert.equal(verify('incorrect', stored), false);
  for (const invalid of ['pbkdf2_sha256$0$s$x', 'pbkdf2_sha256$99999999$s$x', 'pbkdf2_sha256$x$s$x', 'pbkdf2_sha256$10$s$x']) {
    assert.equal(verify(password, invalid), false);
  }
  const { app, db, closeRealtime } = createApp({ database: path.join(directory, 'db.sqlite'), secure: false, serveStatic: false, origin: 'https://test.example' });
  db.prepare('INSERT INTO users(id,name,email,password) VALUES(?,?,?,?)').run('legacy-id', 'Fixture', 'legacy@example.test', stored);
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  cleanupApp = async () => { closeRealtime(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); db.close(); };
  const endpoint = `http://127.0.0.1:${server.address().port}/api/login`;
  async function login(value) { const result = await fetch(endpoint, { method: 'POST', headers: { Origin: 'https://test.example', 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'legacy@example.test', password: value }) }); await result.arrayBuffer(); return result; }
  assert.equal((await login('incorrect')).status, 401);
  assert.equal(db.prepare('SELECT password FROM users WHERE id=?').get('legacy-id').password, stored);
  assert.equal((await login(password)).status, 200);
  const upgraded = db.prepare('SELECT password FROM users WHERE id=?').get('legacy-id').password;
  assert.ok(!upgraded.startsWith('pbkdf2_sha256$'));
  assert.equal(verify(password, upgraded), true);
  assert.equal((await login(password)).status, 200);
  assert.equal(db.prepare('SELECT password FROM users WHERE id=?').get('legacy-id').password, upgraded);
  assert.equal(db.prepare('SELECT count(*) n FROM users').get().n, 1);
});
