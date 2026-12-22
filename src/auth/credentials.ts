import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, { N: 65536, r: 8, p: 2, maxmem: 96 * 1024 * 1024 },
      (error, result) => error ? reject(error) : resolve(result));
  });
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await derive(password, salt);
  return ["scrypt-v1", salt.toString("hex"), key.toString("hex")].join(":");
}

export async function matchesPassword(password: string, encoded?: string | null) {
  // Missing users still incur the full password-check cost.
  const parts = /^scrypt-v1:([a-f0-9]{32}):([a-f0-9]{128})$/.exec(encoded ?? "");
  const actual = await derive(password, parts ? Buffer.from(parts[1], "hex") : Buffer.alloc(16));
  return !!parts && timingSafeEqual(actual, Buffer.from(parts[2], "hex"));
}

export function digest(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function issue(evaluation: boolean) {
  const token = (evaluation ? "eval_" : "web_") + randomBytes(32).toString("base64url");
  const seconds = evaluation ? 3600 : 7 * 86400;
  const row = { tokenHash: digest(token), expiresAt: new Date(Date.now() + seconds * 1000) };
  return { token, seconds, row };
}
