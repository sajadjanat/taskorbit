// Preserve the Telefonchy Plane-password adapter on the current upstream server.
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
export function legacyCompatibleServer(source) {
  // Current releases include the adapter natively. Keep this builder only for
  // reproducing historical installations from pre-integration images.
  if (source.includes("export const verify = verifyPassword;")) return source;
  function replaceOnce(before, after) {
    if (source.split(before).length !== 2)
      throw new Error("Unsupported upstream source: " + before.slice(0, 60));
    source = source.replace(before, after);
  }
  replaceOnce("  scryptSync,", "  scryptSync,\n  pbkdf2Sync,");
  replaceOnce(
    "function verify(value, stored) {",
    `export function verify(value, stored) {
  if (stored.startsWith("pbkdf2_sha256$")) {
    const parts = stored.split("$");
    if (parts.length !== 4 || !/^\\d+$/.test(parts[1])) return false;
    const iterations = Number(parts[1]);
    if (iterations < 1 || iterations > 10000000) return false;
    const expected = Buffer.from(parts[3], "base64");
    if (expected.length !== 32) return false;
    return timingSafeEqual(expected, pbkdf2Sync(value, parts[2], iterations, 32, "sha256"));
  }`,
  );
  replaceOnce(
    '    if (!verify(v.password, u.password)) fail(401, "Invalid email or password");',
    `    if (!verify(v.password, u.password)) fail(401, "Invalid email or password");
    if (u.password.startsWith("pbkdf2_sha256$")) {
      db.prepare("UPDATE users SET password=? WHERE id=? AND password=?")
        .run(hashPassword(v.password), u.id, u.password);
    }`,
  );
  return source;
}
if (process.argv[2] && process.argv[3]) {
  writeFileSync(
    resolve(process.argv[3]),
    legacyCompatibleServer(readFileSync(resolve(process.argv[2]), "utf8")),
  );
}
