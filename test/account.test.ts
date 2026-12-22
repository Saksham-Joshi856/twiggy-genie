import test from "node:test";
import assert from "node:assert/strict";
import { handleAccount, authenticate } from "../src/auth/handlers.ts";
import { digest } from "../src/auth/credentials.ts";
import type { AccountStore, Identity, Session } from "../src/auth/store.ts";
import { handleSearch } from "../src/app/api/search/handler.ts";

function memory() {
  const users = new Map<string, Identity & { email?: string; passwordHash?: string }>();
  const sessions = new Map<string, Session & { id: string; evaluation: boolean }>();
  const store: AccountStore = {
    async register(user, session) {
      if (users.has(user.email)) return false;
      users.set(user.email, { id: user.email, ...user });
      await this.addSession(user.email, session);
      return true;
    },
    async evaluate(profile, session) {
      const id = String(users.size);
      users.set(id, { id, profile, name: "Evaluation" });
      sessions.set(session.tokenHash, { ...session, id, evaluation: true });
    },
    async addSession(id, session) {
      sessions.set(session.tokenHash, { ...session, id, evaluation: false });
    },
    async login(email) {
      const user = users.get(email);
      return user && user.passwordHash ? { ...user, passwordHash: user.passwordHash } : null;
    },
    async resolve(hash, evaluation) {
      const s = sessions.get(hash);
      if (!s || s.evaluation !== evaluation || s.expiresAt.getTime() <= Date.now()) return null;
      return users.get(s.id) ?? null;
    },
    async update(id, profile) { users.get(id)!.profile = profile; },
    async revoke(hash) { sessions.delete(hash); }
  };
  return { store, sessions, users };
}

const origin = "https://example.test";
function request(body: object, headers: Record<string,string> = {}) {
  return new Request(origin + "/", { method: "POST",
    headers: { origin, "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
}
const profile = { city: "Pune", diet: "veg", allergens: ["milk"], budget: 500 };
const credentials = { email: "Tara@example.test", password: "test phrase for offline use" };
const signup = { ...credentials, ...profile, name: "Tara", deliveryAddress: "Demo apartment" };

test("signup stores a password hash and a session digest, logout revokes that session", async () => {
  const { store, users, sessions } = memory();
  const result = await handleAccount(request(signup), "signup", store);
  assert.equal(result.status, 200);
  assert.doesNotMatch(await result.text(), /password|hash|session|token/i);
  const header = result.headers.get("set-cookie")!;
  for (const flag of ["HttpOnly", "Secure", "SameSite=Lax"]) assert.ok(header.includes(flag));
  const cookie = header.split(";")[0];
  const raw = cookie.split("=")[1];
  assert.equal(sessions.has(raw), false);
  assert.ok(sessions.has(digest(raw)));
  assert.match(users.get("tara@example.test")!.passwordHash!, /^scrypt-v1:/);
  assert.equal((await handleAccount(request(signup), "signup", store)).status, 409);
  assert.equal((await handleAccount(request({ ...credentials, password: "incorrect phrase" }), "login", store)).status, 401);
  const login = await handleAccount(request(credentials), "login", store);
  assert.equal(login.status, 200);
  assert.notEqual(login.headers.get("set-cookie"), header);
  assert.ok(await authenticate(request({}, { cookie }), store));
  await handleAccount(request({}, { cookie }), "logout", store);
  assert.equal(await authenticate(request({}, { cookie }), store), null);
  assert.ok(await authenticate(request({}, { cookie: login.headers.get("set-cookie")!.split(";")[0] }), store));
});

test("profile changes are owner-scoped and reject foreign origins and user IDs", async () => {
  const { store, users } = memory();
  const a = await handleAccount(request(signup), "signup", store);
  const b = await handleAccount(request({ ...signup, email: "b@example.test" }), "signup", store);
  const cookie = a.headers.get("set-cookie")!.split(";")[0];
  const second = b.headers.get("set-cookie")!.split(";")[0];
  const edit = { ...profile, budget: 42.25, deliveryAddress: "Second street" };
  assert.equal((await handleAccount(request(edit), "profile", store)).status, 401);
  assert.equal((await handleAccount(request(edit, { cookie, origin: "https://other.test" }), "profile", store)).status, 403);
  assert.equal((await handleAccount(request({ ...edit, userId: "b@example.test" }, { cookie }), "profile", store)).status, 400);
  assert.equal((await handleAccount(request(edit, { cookie }), "profile", store)).status, 200);
  assert.equal(users.get("tara@example.test")!.profile.budgetPaise, 4225);
  assert.equal((await authenticate(request({}, { cookie: second }), store))?.profile.budgetPaise, 50000);
});

test("each eval call creates a fresh identity with a hashed, expiring bearer credential", async () => {
  const { store, sessions, users } = memory();
  for (const diet of ["jain", "eggetarian", "nonveg", "veg", "veg"]) {
    const response = await handleAccount(request({ ...profile, diet }), "eval", store);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("set-cookie"), null);
    const result = await response.json();
    assert.deepEqual(Object.keys(result), ["token"]);
    const bearer = { authorization: "Bearer " + result.token };
    const user = await authenticate(request({}, bearer), store);
    assert.equal(user?.profile.diet, diet);
    assert.deepEqual(user?.profile.allergens, ["dairy"]);
    assert.equal(await authenticate(request({}, { cookie: "twiggy_session=" + result.token }), store), null);
    assert.equal((await handleAccount(request({}, bearer), "profile", store)).status, 403);
    sessions.get(digest(result.token))!.expiresAt = new Date(0);
    assert.equal(await authenticate(request({}, bearer), store), null);
  }
  assert.equal(users.size, 5);
  assert.equal(sessions.size, 5);
});

test("invalid evaluation profiles never create users", async () => {
  const { store, users } = memory();
  for (const edit of [{ allergens: null }, { allergens: ["nuts"] }, { diet: "fruit" }, { budget: -1 },
    { budget: 1.001 }, { budget: 21474836.48 }, { city: "Unknown" }, { userId: "x" }]) {
    assert.equal((await handleAccount(request({ ...profile, ...edit }), "eval", store)).status, 400);
  }
  assert.equal(users.size, 0);
});

test("search cannot relax saved diet, allergy or budget, or ignore invalid credentials", async () => {
  const { store } = memory();
  const response = await handleAccount(request(profile), "eval", store);
  const bearer = { authorization: "Bearer " + (await response.json()).token };
  const base = { ...profile, allergens: [], diet: "nonveg", budgetRupees: 1000, maxMinutes: 90, minSpice: 0 };
  const { city, allergens, diet, budgetRupees, maxMinutes, minSpice } = base;
  const body = { city, allergens, diet, budgetRupees, maxMinutes, minSpice };
  const shop = { id: "R001", name: "Cafe", cuisine: "Healthy", city, lat: 18.52, lng: 73.85, rating: 4, open: true };
  const dish = { id: "D0001", restaurantId: shop.id, kind: "veg" as const, jainFriendly: false,
    prepMinutes: 10, pricePaise: 10000, name: "Lunch", allergens: [] as string[], spiceLevel: 0 };
  const rows = [dish, { ...dish, id: "D0002", kind: "meat" as const },
    { ...dish, id: "D0003", allergens: ["dairy"] }, { ...dish, id: "D0004", pricePaise: 50001 }];
  const provider = async () => ({ restaurants: new Map([[shop.id, shop]]), dishes: new Map(rows.map(row => [row.id, row])) });
  const result = await handleSearch(request(body, bearer), provider, store);
  assert.deepEqual((await result.json()).results.map((d: {dishId:string}) => d.dishId), ["D0001"]);
  const strict = await handleSearch(request({ ...body, diet: "jain" }, bearer), provider, store);
  assert.deepEqual((await strict.json()).results, []);
  assert.equal((await handleSearch(request(body, { authorization: "Bearer bad" }), provider, store)).status, 401);
});

test("same-origin checks use the public host and port even when Next binds a loopback IP", async () => {
  const { store } = memory();
  const send = (origin: string) => handleAccount(new Request("http://127.0.0.1:3000/api/auth/logout", {
    method: "POST", headers: { host: "localhost:3000", origin }
  }), "logout", store);
  assert.equal((await send("http://localhost:3000")).status, 200);
  assert.equal((await send("http://localhost:8000")).status, 403);
  assert.equal((await send("http://localhost.example.test:3000")).status, 403);
  assert.equal((await send("null")).status, 403);
});
