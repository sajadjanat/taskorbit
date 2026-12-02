import { pbkdf2Sync, scryptSync, timingSafeEqual } from "node:crypto";

// Imported Plane accounts retain their password until a successful login
// converts it to the native format. Bounds apply to trusted stored hashes too.
export function verifyPassword(value, stored) {
  if (typeof stored !== "string") return false;
  if (stored.startsWith("pbkdf2_sha256$")) {
    const parts = stored.split("$");
    if (parts.length !== 4 || !/^\d+$/.test(parts[1])) return false;
    const iterations = Number(parts[1]);
    if (iterations < 1 || iterations > 10000000) return false;
    const expected = Buffer.from(parts[3], "base64");
    if (expected.length !== 32) return false;
    return timingSafeEqual(
      expected,
      pbkdf2Sync(value, parts[2], iterations, 32, "sha256"),
    );
  }
  const [salt, key, extra] = stored.split(":");
  if (!salt || !key || extra !== undefined || !/^[a-f0-9]{128}$/i.test(key))
    return false;
  return timingSafeEqual(Buffer.from(key, "hex"), scryptSync(value, salt, 64));
}
