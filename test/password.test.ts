import assert from "node:assert/strict";
import test from "node:test";
import { hashPassword, verifyPassword } from "../src/auth/credentials.ts";

test("Argon2id hashes carry distinct salts and preserve Unicode passwords exactly", async () => {
  const password = "मेरी पसंद • lunch  🥗 ";
  const [one, two] = await Promise.all([hashPassword(password), hashPassword(password)]);
  assert.match(one, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$[\w+/]{22}\$[\w+/]{43}$/);
  assert.notEqual(one.split("$")[4], two.split("$")[4]);
  assert.equal(await verifyPassword(password, one), "current");
  assert.equal(await verifyPassword(password, two), "current");
  assert.equal(await verifyPassword(password.trim(), one), null);
});

test("absent, truncated and unsupported password records fail closed", async () => {
  const password = "example for offline checks";
  const hash = await hashPassword(password);
  for (const bad of [undefined, null, "", "scrypt-v1:00:00", hash.slice(0, -1),
    hash.replace("m=19456", "m=99999999"), hash.replace("v=19", "v=18"), hash + "$extra"]) {
    assert.equal(await verifyPassword(password, bad), null);
  }
});
