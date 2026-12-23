import { handleTracking } from "../src/app/api/orders/tracking.ts";
import type { TrackingService } from "../src/commerce/orders.ts";
import { handleCheckout } from "../src/app/api/orders/handler.ts";
import { failure, type CheckoutService } from "../src/commerce/checkout.ts";
import { handleCart } from "../src/app/api/cart/handler.ts";
import { emptyCart, planCart, type CartService } from "../src/commerce/cart.ts";
import { randomUUID, scryptSync } from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import { handleAccount, authenticate, requireUser } from "../src/auth/handlers.ts";
import { digest } from "../src/auth/credentials.ts";
import type { AccountStore, Identity, Session, TokenInfo } from "../src/auth/store.ts";
import { handleSearch } from "../src/app/api/search/handler.ts";

// Reproduce the exact format written before the Argon2id change.
function legacyHash(password: string) {
  const salt = Buffer.alloc(16, 7);
  const key = scryptSync(password, salt, 64, { N: 65536, r: 8, p: 2, maxmem: 96 * 1024 * 1024 });
  return ["scrypt-v1", salt.toString("hex"), key.toString("hex")].join(":");
}

function memory() {
  const users = new Map<string, Identity & { email?: string; passwordHash?: string }>();
  const sessions = new Map<string, Session & { id: string; info?: TokenInfo }>();
  const store: AccountStore = {
    async register(user, session) {
      if (users.has(user.email)) return false;
      users.set(user.email, { id: user.email, ...user });
      sessions.set(session.tokenHash, { ...session, id: user.email });
      return true;
    },
    async evaluate(profile, session) {
      const id = String(users.size);
      users.set(id, { id, profile, name: "Evaluation" });
      sessions.set(session.tokenHash, { ...session, id });
    },
    async finishLogin(id, verifiedHash, session, upgrade) {
      const user = users.get(id);
      if (user?.passwordHash !== verifiedHash) return false;
      if (upgrade) user.passwordHash = upgrade;
      sessions.set(session.tokenHash, { ...session, id });
      return true;
    },
    async login(email) {
      const user = users.get(email);
      return user && user.passwordHash ? { ...user, passwordHash: user.passwordHash } : null;
    },
    async createPersonal(id, session, label) {
      const info = { id: randomUUID(), label, createdAt: new Date(), expiresAt: session.expiresAt };
      sessions.set(session.tokenHash, { ...session, id, info });
      return info;
    },
    async listPersonal(id) {
      return [...sessions.values()].flatMap(s =>
        s.id === id && s.info && s.expiresAt.getTime() > Date.now() ? [s.info] : []);
    },
    async revokePersonal(id, tokenId) {
      for (const [hash, s] of sessions) {
        if (s.id === id && s.info?.id === tokenId && s.expiresAt.getTime() > Date.now()) {
          return sessions.delete(hash);
        }
      }
      return false;
    },
    async resolve(hash, kind) {
      const s = sessions.get(hash);
      if (!s || s.kind !== kind || s.expiresAt.getTime() <= Date.now()) return null;
      return users.get(s.id) ?? null;
    },
    async update(id, profile) { users.get(id)!.profile = profile; },
    async revokeWeb(hash) { if (sessions.get(hash)?.kind === "WEB") sessions.delete(hash); }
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
  assert.match(users.get("tara@example.test")!.passwordHash!, /^\$argon2id\$/);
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

test("a profile search cannot silently become a guest search after sign-out", async () => {
  const { store } = memory();
  const body = { city: "Pune", allergens: [], diet: "veg", budgetRupees: 500, maxMinutes: 60, minSpice: 0 };
  let loads = 0;
  const catalogue = async () => {
    loads++;
    return { restaurants: new Map(), dishes: new Map() };
  };
  const stale = await handleSearch(request(body, { "x-twiggy-view": "stale" }), catalogue, store);
  assert.equal(stale.status, 401);
  assert.equal(loads, 0);
  assert.equal((await handleSearch(request(body), catalogue, store)).status, 200);
  assert.equal(loads, 1);
});

async function browser(store: AccountStore, email: string) {
  const res = await handleAccount(request({ ...signup, email }), "signup", store);
  assert.equal(res.status, 200);
  const cookie = res.headers.get("set-cookie")!.split(";")[0];
  const { user } = await res.json();
  assert.match(user.viewKey, /^[a-f0-9]{32}$/);
  return { cookie, "x-twiggy-view": user.viewKey as string };
}

test("personal tokens are shown once, scoped to the owner and independently revocable", async () => {
  const { store, sessions } = memory();
  const a = await browser(store, "first@example.test");
  const b = await browser(store, "second@example.test");
  const create = await handleAccount(request({ label: " My client " }, a), "createToken", store);
  assert.equal(create.status, 201);
  assert.match(create.headers.get("cache-control")!, /no-store/);
  const { token, info } = await create.json();
  assert.equal(info.label, "My client");
  assert.match(token, /^pat_[\w-]{43}$/);
  assert.equal(sessions.has(token), false);
  assert.equal(sessions.get(digest(token))?.kind, "PERSONAL");
  assert.deepEqual(Object.keys(info).sort(), ["createdAt", "expiresAt", "id", "label"]);
  const list = (h: typeof a) => handleAccount(request({}, h), "listTokens", store);
  assert.deepEqual(await (await list(a)).json(), { tokens: [info] });
  assert.deepEqual(await (await list(b)).json(), { tokens: [] });
  const bearer = { authorization: "Bearer " + token };
  assert.equal((await authenticate(request({}, { ...bearer, cookie: b.cookie }), store))?.id, "first@example.test");
  assert.equal((await handleAccount(request({ id: info.id }, b), "revokeToken", store)).status, 404);
  assert.equal((await handleAccount(request({}, bearer), "session", store)).status, 200);
  const next = await (await handleAccount(request({ label: "Other client" }, a), "createToken", store)).json();
  assert.notEqual(next.token, token);
  assert.equal((await handleAccount(request({ id: info.id }, a), "revokeToken", store)).status, 200);
  assert.equal(await authenticate(request({}, bearer), store), null);
  assert.ok(await authenticate(request({}, a), store));
  const other = { authorization: "Bearer " + next.token };
  assert.ok(await authenticate(request({}, other), store));
  sessions.get(digest(next.token))!.expiresAt = new Date(0);
  assert.equal(await authenticate(request({}, other), store), null);
  assert.deepEqual(await (await list(a)).json(), { tokens: [] });
});

test("token management requires the current browser account and validates writes", async () => {
  const { store } = memory();
  const web = await browser(store, "manager@example.test");
  const ev = await (await handleAccount(request(profile), "eval", store)).json();
  const pat = await (await handleAccount(request({ label: "Test" }, web), "createToken", store)).json();
  for (const action of ["listTokens", "createToken", "revokeToken"]) {
    assert.equal((await handleAccount(request({}), action, store)).status, 401);
    for (const token of [ev.token, pat.token]) {
      assert.equal((await handleAccount(request({}, { ...web, authorization: "Bearer " + token }), action, store)).status, 403);
    }
    if (action !== "listTokens") {
      assert.equal((await handleAccount(request({}, { ...web, origin: "https://elsewhere.test" }), action, store)).status, 403);
    }
  }
  for (const body of [{ label: " " }, { label: "a".repeat(41) }, { label: "Test", userId: "x" }]) {
    assert.equal((await handleAccount(request(body, web), "createToken", store)).status, 400);
  }
  assert.equal((await handleAccount(request({ id: "bad" }, web), "revokeToken", store)).status, 400);
  assert.equal(await authenticate(request({}, { cookie: "twiggy_session=" + pat.token }), store), null);
  assert.equal(await authenticate(request({}, { authorization: "Bearer " + web.cookie.split("=")[1] }), store), null);
  await handleAccount(request({}, web), "logout", store);
  assert.ok(await authenticate(request({}, { authorization: "Bearer " + pat.token }), store));
});

test("required authentication rejects missing, expired, replaced and malformed credentials", async () => {
  const { store, sessions } = memory();
  const a = await browser(store, "old@example.test");
  const b = await browser(store, "new@example.test");
  const stale = { ...a, cookie: b.cookie };
  const valid = await requireUser(request({}, b), store);
  assert.ok(!(valid instanceof Response) && valid.id === "new@example.test");
  const ev = await (await handleAccount(request(profile), "eval", store)).json();
  assert.ok(!((await requireUser(request({}, { authorization: "Bearer " + ev.token }), store)) instanceof Response));
  sessions.get(digest(a.cookie.split("=")[1]))!.expiresAt = new Date(0);
  const invalid: Record<string, string>[] = [{}, a, stale, { cookie: b.cookie, authorization: "Bearer bad" }];
  for (const headers of invalid) {
    const result = await requireUser(request({}, headers), store);
    assert.ok(result instanceof Response);
    assert.equal(result.status, 401);
    assert.equal(result.headers.get("www-authenticate"), "Bearer");
  }
  assert.equal((await handleAccount(request({ label: "stale" }, stale), "createToken", store)).status, 401);
  assert.equal((await handleAccount(request({}, stale), "logout", store)).status, 401);
  assert.ok(await authenticate(request({}, b), store));
});

test("new accounts use Argon2id and normal logins leave the stored hash alone", async () => {
  const { store, users } = memory();
  const email = "fresh@example.test";
  const body = { ...signup, email };
  assert.equal((await handleAccount(request(body), "signup", store)).status, 200);
  const stored = users.get(email)!.passwordHash!;
  assert.match(stored, /^\$argon2id\$v=19\$/);
  const login = await handleAccount(request({ email, password: body.password }), "login", store);
  assert.equal(login.status, 200);
  assert.equal(users.get(email)!.passwordHash, stored);
});

test("a legacy password upgrades only after successful login and keeps the same owner", async () => {
  const { store, users, sessions } = memory();
  const email = "returning@example.test";
  const account = { ...signup, email };
  const first = await handleAccount(request(account), "signup", store);
  const cookie = first.headers.get("set-cookie")!.split(";")[0];
  const original = users.get(email)!;
  const legacy = legacyHash(account.password);
  original.passwordHash = legacy;
  const login = (password: string) => handleAccount(request({ email, password }), "login", store);
  const bad = await login("incorrect password");
  assert.equal(bad.status, 401);
  assert.equal(bad.headers.get("set-cookie"), null);
  assert.equal(users.get(email)!.passwordHash, legacy);
  assert.equal(sessions.size, 1);
  const accepted = await login(account.password);
  assert.equal(accepted.status, 200);
  assert.doesNotMatch(await accepted.text(), /scrypt|argon2|password/i);
  const upgraded = users.get(email)!.passwordHash!;
  assert.match(upgraded, /^\$argon2id\$/);
  assert.equal((await authenticate(request({}, { cookie }), store))?.id, original.id);
  assert.equal((await login(account.password)).status, 200);
  assert.equal(users.get(email)!.passwordHash, upgraded);
  assert.equal(users.size, 1);
});

test("a password change during verification prevents a stale session and upgrade", async () => {
  const { store, users, sessions } = memory();
  const email = "race@example.test";
  await handleAccount(request({ ...signup, email }), "signup", store);
  const user = users.get(email)!;
  const newer = user.passwordHash!;
  user.passwordHash = legacyHash(signup.password);
  const save = store.finishLogin;
  store.finishLogin = async (...args) => {
    user.passwordHash = newer;
    return save(...args);
  };
  const res = await handleAccount(request({ email, password: signup.password }), "login", store);
  assert.equal(res.status, 409);
  assert.equal(res.headers.get("set-cookie"), null);
  assert.equal(user.passwordHash, newer);
  assert.equal(sessions.size, 1);
});

test("signup cannot claim a reserved demo email before seeding", async () => {
  const { store, users, sessions } = memory();
  for (const email of [" AARAV@twiggy.test ", "meera@twiggy.test"]) {
    assert.equal((await handleAccount(request({ ...signup, email }), "signup", store)).status, 409);
  }
  assert.equal(users.size, 0);
  assert.equal(sessions.size, 0);
});

function readProfile(store: AccountStore, headers: Record<string, string>, query = "") {
  return handleAccount(new Request(origin + "/api/profile" + query, { headers }), "readProfile", store);
}

function saveProfile(store: AccountStore, headers: Record<string, string>, body: object) {
  return handleAccount(new Request(origin + "/api/profile", {
    method: "PUT", headers: { origin, "content-type": "application/json", ...headers },
    body: JSON.stringify(body)
  }), "profile", store);
}

test("profile reads and writes stay with the current account across browser and token requests", async () => {
  const { store } = memory();
  const a = await browser(store, "profile-a@example.test");
  const b = await browser(store, "profile-b@example.test");
  const token = await (await handleAccount(request({ label: "Reader" }, a), "createToken", store)).json();
  const bearer = { authorization: "Bearer " + token.token };
  const stale = { ...a, cookie: b.cookie };
  const edit = { ...profile, city: "Delhi", deliveryAddress: "  Gate 2  ", diet: "eggetarian",
    allergens: ["soya", "milk", "dairy"], budget: "299.99", maxDeliveryMinutes: 25 };
  const invalid: Record<string, string>[] = [{}, stale, { cookie: a.cookie, authorization: "Bearer invalid" }];
  for (const headers of invalid) {
    assert.equal((await readProfile(store, headers)).status, 401);
  }
  assert.equal((await readProfile(store, a, "?userId=profile-b")).status, 400);
  assert.equal((await saveProfile(store, stale, edit)).status, 401);
  assert.equal((await saveProfile(store, bearer, edit)).status, 403);
  assert.equal((await saveProfile(store, a, edit)).status, 200);
  const res = await readProfile(store, bearer);
  assert.match(res.headers.get("cache-control")!, /no-store/);
  const expected = { profile: { city: "Delhi", deliveryAddress: "Gate 2", diet: "eggetarian",
    allergens: ["dairy", "soy"], budgetPaise: 29999, maxDeliveryMinutes: 25 } };
  assert.deepEqual(await res.json(), expected);
  assert.deepEqual(await (await readProfile(store, a)).json(), expected);
  const other = (await (await readProfile(store, b)).json()).profile;
  assert.equal(other.city, "Pune");
  assert.equal(other.maxDeliveryMinutes, 60);
  await handleAccount(request({ id: token.info.id }, a), "revokeToken", store);
  assert.equal((await readProfile(store, bearer)).status, 401);
});

test("profile times are whole minutes, invalid edits leave the profile intact and older forms keep the limit", async () => {
  const { store } = memory();
  const owner = await browser(store, "minutes@example.test");
  const edit = { ...profile, deliveryAddress: "Demo 2" };
  for (const maxDeliveryMinutes of [1440, 1, 22]) {
    const result = await saveProfile(store, owner, { ...edit, maxDeliveryMinutes });
    assert.equal(result.status, 200);
    assert.equal((await result.json()).user.profile.maxDeliveryMinutes, maxDeliveryMinutes);
  }
  for (const maxDeliveryMinutes of [null, true, 0, -1, 5.1, 1441, "30", ""]) {
    const result = await saveProfile(store, owner, { ...edit, budget: 1000, maxDeliveryMinutes });
    assert.equal(result.status, 400);
  }
  assert.equal((await (await readProfile(store, owner)).json()).profile.budgetPaise, 50000);
  const legacy = await saveProfile(store, owner, { ...edit, budget: 400 });
  assert.equal((await legacy.json()).user.profile.maxDeliveryMinutes, 22);
  assert.equal((await handleAccount(request({ ...signup, maxDeliveryMinutes: 0 }), "signup", store)).status, 400);
});

test("signed-in searches use saved limits by default and can only narrow them", async () => {
  const { store } = memory();
  const owner = await browser(store, "search-defaults@example.test");
  const edit = { ...profile, deliveryAddress: "Demo", maxDeliveryMinutes: 25 };
  const shop = { id: "R001", name: "Cafe", cuisine: "Healthy", city: "Pune", lat: 18.5204, lng: 73.8567, rating: 4, open: true };
  const dish = { id: "exact", restaurantId: shop.id, kind: "veg" as const, jainFriendly: false,
    prepMinutes: 25, pricePaise: 50000, name: "Lunch", allergens: [] as string[], spiceLevel: 0 };
  const rows = [dish, { ...dish, id: "slow", prepMinutes: 26 }, { ...dish, id: "meat", kind: "meat" as const },
    { ...dish, id: "dairy", allergens: ["dairy"] }, { ...dish, id: "over", pricePaise: 50001 }];
  const provider = async () => ({ restaurants: new Map([[shop.id, shop]]), dishes: new Map(rows.map(row => [row.id, row])) });
  const ids = async (body: object) => {
    const result = await handleSearch(request(body, owner), provider, store);
    assert.equal(result.status, 200);
    return (await result.json()).results.map((row: { dishId: string }) => row.dishId);
  };
  assert.equal((await saveProfile(store, owner, edit)).status, 200);
  assert.deepEqual(await ids({}), ["exact"]);
  assert.deepEqual(await ids({ diet: "nonveg", allergens: [], budgetRupees: 999, maxMinutes: 90 }), ["exact"]);
  assert.deepEqual(await ids({ maxMinutes: 24 }), []);
  assert.deepEqual(await ids({ budgetRupees: 500, budgetMode: "under" }), []);
  for (const invalid of [{ maxMinutes: null }, { maxMinutes: 25.5 }, { diet: null }, { city: "Mumbai" }]) {
    assert.equal((await handleSearch(request(invalid, owner), provider, store)).status, 400);
  }
  assert.equal((await saveProfile(store, owner, { ...edit, maxDeliveryMinutes: 26 })).status, 200);
  assert.deepEqual(await ids({}), ["exact", "slow"]);
  assert.equal((await handleSearch(request({}), provider, store)).status, 400);
});

test("evaluation accounts have no implicit delivery limit and cannot edit their profile", async () => {
  const { store } = memory();
  const result = await handleAccount(request(profile), "eval", store);
  const bearer = { authorization: "Bearer " + (await result.json()).token };
  const read = await readProfile(store, bearer);
  assert.equal(read.status, 200);
  assert.equal((await read.json()).profile.maxDeliveryMinutes, null);
  assert.equal((await saveProfile(store, bearer, { ...profile, deliveryAddress: "Example" })).status, 403);
  const extra = await handleAccount(request({ ...profile, maxDeliveryMinutes: 30 }), "eval", store);
  assert.equal(extra.status, 400);
});

test("a failed profile lookup cannot fall back to public search", async () => {
  const { store } = memory();
  const owner = await browser(store, "unavailable@example.test");
  store.resolve = async () => { throw new Error("internal database details"); };
  const read = await readProfile(store, owner);
  assert.equal(read.status, 503);
  assert.doesNotMatch(await read.text(), /internal database/);
  const result = await handleSearch(request({}, owner), async () => assert.fail("Unexpected menu read"), store);
  assert.equal(result.status, 503);
  assert.equal((await result.json()).error.code, "ACCOUNT_UNAVAILABLE");
});

test("profile updates round-trip the six cities, four diets and seven allergen groups", async () => {
  const { store } = memory();
  const owner = await browser(store, "cities@example.test");
  const cities = ["Pune", "Bengaluru", "Mumbai", "Delhi", "Chennai", "Hyderabad"];
  const diets = ["veg", "jain", "eggetarian", "nonveg"];
  const allergens = ["peanut", "tree_nut", "dairy", "egg", "soy", "gluten", "shellfish"];
  for (const [i, city] of cities.entries()) {
    const diet = diets[i % diets.length];
    const edit = { city, diet, allergens, deliveryAddress: city + " Gate", maxDeliveryMinutes: 30 };
    assert.equal((await saveProfile(store, owner, { ...edit, budget: 450 })).status, 200);
    assert.deepEqual(await (await readProfile(store, owner)).json(), { profile: { ...edit, budgetPaise: 45000 } });
  }
});

test("cart writes require the right browser session, origin and exact input", async () => {
  const { store, users } = memory();
  const session = await browser(store, "cart@example.test");
  const data = { dishId: "D2114" };
  const neverRun: CartService = async () => { throw new Error("Unexpected cart access"); };
  const call = (body: object, headers = {}) => handleCart(request(body, headers), store, neverRun);
  assert.equal((await call(data)).status, 401);
  assert.equal((await call(data, { ...session, origin: "https://foreign.test" })).status, 403);
  assert.equal((await call(data, { ...session, "x-twiggy-view": "old" })).status, 401);
  for (const extra of [{ userId: "other" }, { pricePaise: 1 }, { restaurantId: "R001" },
    { dishId: "wrong" }, { quantity: null }, { quantity: 0 }, { quantity: 1.2 }]) {
    assert.equal((await call({ ...data, ...extra }, session)).status, 400);
  }
  const result = await handleCart(request(data, { ...session, "If-Match": '"3"' }), store,
    async (id, action, version) => {
      assert.equal(id, "cart@example.test");
      assert.equal(action.type, "add");
      return planCart(users.get(id)!.profile, emptyCart(4), action, undefined, version);
    });
  assert.equal(result.status, 412);
  assert.equal((await result.json()).error.code, "STALE_CART");
  assert.match(result.headers.get("cache-control")!, /no-store/);
});

test("bearer cart reads use only the resolved owner and redact storage failures", async () => {
  const { store, users } = memory();
  const get = async () => {
    const tokenResponse = await handleAccount(request(profile), "eval", store);
    const { token } = await tokenResponse.json();
    return new Request(origin + "/api/cart", { headers: { authorization: "Bearer " + token } });
  };
  for (const expected of ["0", "1"]) {
    const req = await get();
    const result = await handleCart(req, store, async (id, action) => {
      assert.equal(id, expected);
      return planCart(users.get(id)!.profile, emptyCart(), action);
    });
    assert.equal(result.status, 200);
    assert.deepEqual(Object.keys(await result.json()), ["cart"]);
    const failed = await handleCart(req, store, async () => { throw new Error("private connection detail"); });
    assert.equal(failed.status, 503);
    assert.doesNotMatch(await failed.text(), /private connection/);
  }
});

test("checkout requires authentication and same-origin browser writes", async () => {
  const { store } = memory();
  const session = await browser(store, "order@example.test");
  const run: CheckoutService = async () => { throw new Error("Should not reach storage"); };
  const preview = (headers: Record<string, string>) => handleCheckout(request({}, headers), "preview", store, run);
  assert.equal((await preview({})).status, 401);
  assert.equal((await preview({ ...session, "x-twiggy-view": "wrong" })).status, 401);
  assert.equal((await preview({ ...session, origin: "https://other.test" })).status, 403);
  for (const fields of [{ userId: "other" }, { totalPaise: 0 }, { cartVersion: -1 }, { cartVersion: "2" }]) {
    assert.equal((await handleCheckout(request(fields, session), "preview", store, run)).status, 400);
  }
});

test("placement rejects missing consent, malformed credentials and spoofed order fields", async () => {
  const { store } = memory();
  const session = await browser(store, "place@example.test");
  const data = { confirmationId: "ord_" + "a".repeat(43), approved: true, idempotencyKey: randomUUID() };
  const run: CheckoutService = async () => { throw new Error("Private database details"); };
  for (const edit of [{ approved: false }, { approved: undefined }, { approved: "yes" },
    { idempotencyKey: undefined }, { confirmationId: undefined }, { confirmationId: "abc" },
    { secondApprovalId: "skip" }, { confirmationsCompleted: 2 }, { price: 1 }, { userId: "someone" }]) {
    const response = await handleCheckout(request({ ...data, ...edit }, session), "place", store, run);
    assert.equal(response.status, 400);
  }
  const response = await handleCheckout(request(data, session), "place", store, run);
  assert.equal(response.status, 503);
  assert.doesNotMatch(await response.text(), /Private database/);
});

test("checkout passes only the resolved bearer owner and returns private responses", async () => {
  const { store } = memory();
  const { token } = await (await handleAccount(request(profile), "eval", store)).json();
  const headers = { authorization: "Bearer " + token };
  const res = await handleCheckout(request({ cartVersion: 4 }, headers), "preview", store, async (id, action) => {
    assert.equal(id, "0");
    assert.deepEqual(action, { type: "preview", cartVersion: 4 });
    return failure("STALE_PREVIEW", "Review the new cart.");
  });
  assert.equal(res.status, 409);
  assert.match(res.headers.get("cache-control")!, /no-store/);
});

test("tracking requires a valid owner and rejects spoofed status, time and cursor fields", async () => {
  const { store } = memory();
  const session = await browser(store, "history@example.test");
  const id = randomUUID();
  const run: TrackingService = async () => { throw new Error("Private order details"); };
  const get = (query: string, headers: Record<string,string> = session) =>
    new Request(origin + "/api/orders" + query, { headers });
  assert.equal((await handleTracking(get("", {}), store, run)).status, 401);
  assert.equal((await handleTracking(get("", { ...session, "x-twiggy-view": "old" }), store, run, id)).status, 401);
  for (const query of ["?userId=0", "?before=", "?before=bad", "?before=" + id + "&before=" + id, "?speed=2"]) {
    assert.equal((await handleTracking(get(query), store, run)).status, 400);
  }
  assert.equal((await handleTracking(get(""), store, run, "invalid")).status, 400);
  const res = await handleTracking(get(""), store, run, id);
  assert.equal(res.status, 503);
  assert.doesNotMatch(await res.text(), /Private order/);
  for (const fields of [{}, { confirmed: "true" }, { confirmed: false }, { confirmed: true, status: "PLACED" },
    { confirmed: true, now: 0 }, { confirmed: true, userId: "other" }]) {
    assert.equal((await handleTracking(request(fields, session), store, run, id)).status, 400);
  }
  const foreign = request({ confirmed: true }, { ...session, origin: "https://other.test" });
  assert.equal((await handleTracking(foreign, store, run, id)).status, 403);
});

test("bearer cancellation uses the resolved identity and hides other owners' orders", async () => {
  const { store } = memory();
  const { token } = await (await handleAccount(request(profile), "eval", store)).json();
  const id = randomUUID();
  const req = request({ confirmed: true }, { authorization: "Bearer " + token });
  const res = await handleTracking(req, store, async (owner, action) => {
    assert.equal(owner, "0");
    assert.deepEqual(action, { type: "cancel", id });
    return null;
  }, id);
  assert.equal(res.status, 404);
  assert.match(res.headers.get("cache-control")!, /no-store/);
});
