import type { TokenKind } from "./store.ts";
import { argon2, createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

const cost = { memory: 19456, passes: 2, parallelism: 1, tagLength: 32 };
const prefix = `$argon2id$v=19$m=${cost.memory},t=${cost.passes},p=${cost.parallelism}$`;

// PHC strings use standard base64 without padding. Never take KDF costs from input.
function base64(value: Buffer) {
  return value.toString("base64").replace(/=+$/, "");
}

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    argon2("argon2id", { ...cost, message: password, nonce: salt },
      (error, result) => error ? reject(error) : resolve(result));
  });
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await derive(password, salt);
  return prefix + base64(salt) + "$" + base64(key);
}

export async function verifyPassword(password: string, encoded?: string | null) {
  const legacy = /^scrypt-v1:([a-f0-9]{32}):([a-f0-9]{128})$/.exec(encoded ?? "");
  if (legacy) {
    const key = await new Promise<Buffer>((resolve, reject) => {
      scrypt(password, Buffer.from(legacy[1], "hex"), 64,
        { N: 65536, r: 8, p: 2, maxmem: 96 * 1024 * 1024 },
        (error, result) => error ? reject(error) : resolve(result));
    });
    return timingSafeEqual(key, Buffer.from(legacy[2], "hex")) ? "legacy" : null;
  }

  const fields = encoded?.startsWith(prefix)
    ? /^([A-Za-z0-9+/]{22})\$([A-Za-z0-9+/]{43})$/.exec(encoded.slice(prefix.length))
    : null;
  // Unknown users and invalid records still incur a full Argon2id operation.
  const salt = fields ? Buffer.from(fields[1], "base64") : Buffer.alloc(16);
  const actual = await derive(password, salt);
  if (!fields || base64(salt) !== fields[1]) return null;
  return timingSafeEqual(Buffer.from(base64(actual)), Buffer.from(fields[2])) ? "current" : null;
}

export function digest(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

const lifetimes = {
  WEB: { prefix: "web_", seconds: 7 * 86400 },
  EVALUATION: { prefix: "eval_", seconds: 3600 },
  PERSONAL: { prefix: "pat_", seconds: 30 * 86400 }
};

export function issue(kind: TokenKind) {
  const { prefix, seconds } = lifetimes[kind];
  const token = prefix + randomBytes(32).toString("base64url");
  const row = { kind, tokenHash: digest(token), expiresAt: new Date(Date.now() + seconds * 1000) };
  return { token, seconds, row };
}
