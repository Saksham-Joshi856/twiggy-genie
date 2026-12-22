import assert from "node:assert/strict";
import test from "node:test";
import { demoTarget, demos, missingDemos } from "../scripts/demo-accounts.ts";
import { isDemoAccount, isDemoEmail } from "../src/auth/demo.ts";
import { parsePreferences } from "../src/commerce/preferences.ts";

test("demo credentials and validated profiles are distinct", () => {
  assert.equal(demos.length, 2);
  for (const key of ["id", "email", "password"] as const) {
    assert.equal(new Set(demos.map(d => d[key])).size, 2);
  }
  for (const { id, email, password, profile } of demos) {
    assert.ok(isDemoAccount(id) && isDemoEmail(email));
    assert.ok(password.length >= 12);
    assert.deepEqual(parsePreferences({ ...profile, budget: profile.budgetPaise / 100 }), profile);
  }
  assert.deepEqual(demos.map(d => [d.profile.city, d.profile.diet, ...d.profile.allergens, d.profile.budgetPaise]),
    [["Bengaluru", "veg", "peanut", 30000], ["Pune", "jain", "dairy", 50000]]);
});

test("seeding both, one or no missing accounts never takes over a conflicting record", () => {
  const existing = demos.map(({ id, email }) => ({ id, email, accountType: "REGISTERED" }));
  assert.deepEqual(missingDemos([]), demos);
  assert.deepEqual(missingDemos([existing[0]]), [demos[1]]);
  assert.deepEqual(missingDemos(existing), []);
  for (const mismatch of [{ id: "unrelated" }, { email: "elsewhere@example.test" }, { accountType: "EVALUATION" }]) {
    assert.throws(() => missingDemos([{ ...existing[1], ...mismatch }]), /conflict/);
  }
});

test("the demo seed needs a matching direct and pooled Neon database", () => {
  const direct = "postgresql://role@ep-abc.region.neon.tech/neondb?sslmode=require";
  const pooled = direct.replace("ep-abc", "ep-abc-pooler");
  assert.equal(demoTarget(direct, pooled), "ep-abc/neondb");
  assert.throws(() => demoTarget(pooled, direct));
  assert.throws(() => demoTarget(direct, pooled.replace("ep-abc", "ep-other")));
  assert.throws(() => demoTarget(direct, pooled.replace("neondb", "other")));
  assert.throws(() => demoTarget(direct, ""));
});
