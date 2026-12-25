import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import { digest } from "../src/auth/credentials.ts";
import { handleAccount } from "../src/auth/handlers.ts";
import type { AccountStore, Identity, Session, TokenInfo } from "../src/auth/store.ts";
import { authenticateMcpRequest } from "../src/mcp/auth.ts";
import { handleMcpRequest } from "../src/mcp/handler.ts";
import { catalogueServices } from "./mcp-fixture.ts";

const mcpServices = catalogueServices();

function createMemoryStore() {
  const users = new Map<string, Identity & { email?: string; passwordHash?: string }>();
  const sessions = new Map<string, Session & { id: string; info?: TokenInfo; revoked?: boolean }>();

  const store: AccountStore = {
    async register(user, session) {
      if (users.has(user.email)) return false;
      users.set(user.email, { id: user.email, ...user });
      sessions.set(session.tokenHash, { ...session, id: user.email });
      return true;
    },
    async evaluate(profile, session) {
      const id = "eval-user-" + users.size;
      users.set(id, { id, profile, name: "Evaluation" });
      sessions.set(session.tokenHash, { ...session, id });
    },
    async login(email) {
      const user = users.get(email);
      return user && user.passwordHash ? { ...user, passwordHash: user.passwordHash } : null;
    },
    async finishLogin(id, verifiedHash, session, upgrade) {
      const user = users.get(id);
      if (user?.passwordHash !== verifiedHash) return false;
      if (upgrade) user.passwordHash = upgrade;
      sessions.set(session.tokenHash, { ...session, id });
      return true;
    },
    async createPersonal(id, session, label) {
      const info = { id: randomUUID(), label, createdAt: new Date(), expiresAt: session.expiresAt };
      sessions.set(session.tokenHash, { ...session, id, info });
      return info;
    },
    async listPersonal(id) {
      return [...sessions.values()].flatMap(s =>
        s.id === id && s.info && !s.revoked && s.expiresAt.getTime() > Date.now() ? [s.info] : []
      );
    },
    async revokePersonal(id, tokenId) {
      for (const s of sessions.values()) {
        if (s.id === id && s.info?.id === tokenId && !s.revoked && s.expiresAt.getTime() > Date.now()) {
          s.revoked = true;
          return true;
        }
      }
      return false;
    },
    async resolve(hash, kind) {
      const s = sessions.get(hash);
      if (!s || s.revoked || s.kind !== kind || s.expiresAt.getTime() <= Date.now()) return null;
      return users.get(s.id) ?? null;
    },
    async revokeWeb(hash) {
      const s = sessions.get(hash);
      if (s?.kind === "WEB") s.revoked = true;
    },
    async update(id, profile) {
      users.get(id)!.profile = profile;
    }
  };

  return { store, users, sessions };
}

const origin = "https://example.test";

function jsonPost(path: string, body: object, headers: Record<string, string> = {}) {
  return new Request(origin + path, {
    method: "POST",
    headers: { origin, "content-type": "application/json", ...headers },
    body: JSON.stringify(body)
  });
}

function mcpInitRequest(headers: Record<string, string> = {}) {
  return new Request(origin + "/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...headers
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-11-25",
        capabilities: {},
        clientInfo: { name: "test-client", version: "1.0.0" }
      }
    })
  });
}

async function signupAndMintPersonal(store: AccountStore, email: string, city: string, budget = 500) {
  const signup = await handleAccount(
    jsonPost("/api/auth/signup", {
      name: "User " + city,
      email,
      password: "offline test passphrase",
      city,
      deliveryAddress: city + " Gate 1",
      diet: "veg",
      allergens: ["peanut"],
      budget
    }),
    "signup",
    store
  );
  assert.equal(signup.status, 200);
  const cookie = signup.headers.get("set-cookie")!.split(";")[0];
  const { user } = await signup.json();
  const tokenRes = await handleAccount(
    jsonPost("/api/auth/tokens", { label: "MCP Client" }, { cookie, "x-twiggy-view": user.viewKey }),
    "createToken",
    store
  );
  assert.equal(tokenRes.status, 201);
  const created = await tokenRes.json();
  return { cookie, webToken: cookie.split("=")[1], pat: created.token as string, patInfo: created.info as TokenInfo };
}

test("missing Authorization header and cookie-only requests return 401 with Bearer challenge", async () => {
  const { store } = createMemoryStore();
  const { cookie } = await signupAndMintPersonal(store, "a@example.test", "Pune");

  const cases: Record<string, string>[] = [{}, { cookie }];
  for (const headers of cases) {
    const res = await handleMcpRequest(mcpInitRequest(headers), store, mcpServices);
    assert.equal(res.status, 401);
    assert.equal(res.headers.get("www-authenticate"), "Bearer");
    assert.match(res.headers.get("cache-control") ?? "", /no-store/);
  }
});

test("invalid auth schemes and malformed bearer tokens are rejected with 401", async () => {
  const { store } = createMemoryStore();
  const { pat } = await signupAndMintPersonal(store, "scheme@example.test", "Pune");
  const malformedHeaders = [
    "Basic dXNlcjpwYXNz",
    "Token " + pat,
    "Bearer",
    "Bearer ",
    "Bearer  " + pat,
    "Bearer " + pat + " extra",
    "Bearer bad",
    "Bearer pat_short",
    "Bearer PAT_" + pat.slice(4),
    "Bearer EVAL_" + randomBytes(32).toString("base64url")
  ];

  for (const authorization of malformedHeaders) {
    const res = await handleMcpRequest(mcpInitRequest({ authorization }), store, mcpServices);
    assert.equal(res.status, 401);
    assert.match(res.headers.get("www-authenticate") ?? "", /^Bearer\b/);
    assert.match(res.headers.get("cache-control") ?? "", /no-store/);
  }

  // Reject bearer requests accompanied by a browser view marker.
  const withView = await handleMcpRequest(
    mcpInitRequest({ authorization: "Bearer " + pat, "x-twiggy-view": "stale" }),
    store,
    mcpServices
  );
  assert.equal(withView.status, 401);
});

test("unknown, expired, revoked and web_ session tokens are rejected", async () => {
  const { store, sessions } = createMemoryStore();
  const { pat, patInfo, webToken } = await signupAndMintPersonal(store, "revoked@example.test", "Bengaluru");
  const unknownPat = "pat_" + randomBytes(32).toString("base64url");
  const unknownEval = "eval_" + randomBytes(32).toString("base64url");

  // Unknown tokens
  for (const token of [unknownPat, unknownEval]) {
    const res = await handleMcpRequest(mcpInitRequest({ authorization: "Bearer " + token }), store, mcpServices);
    assert.equal(res.status, 401);
  }

  // Web session token sent as Bearer
  const webBearer = await handleMcpRequest(mcpInitRequest({ authorization: "Bearer " + webToken }), store, mcpServices);
  assert.equal(webBearer.status, 401);

  // Revoked personal token
  const revoked = await store.revokePersonal("revoked@example.test", patInfo.id);
  assert.equal(revoked, true);
  const revokedRes = await handleMcpRequest(mcpInitRequest({ authorization: "Bearer " + pat }), store, mcpServices);
  assert.equal(revokedRes.status, 401);

  // Expired evaluation token
  const evalRes = await handleAccount(
    jsonPost("/api/eval/token", { city: "Pune", diet: "veg", allergens: ["peanut"], budget: 500 }),
    "eval",
    store
  );
  assert.equal(evalRes.status, 200);
  const { token: evalToken } = await evalRes.json();
  sessions.get(digest(evalToken))!.expiresAt = new Date(0);
  const expiredRes = await handleMcpRequest(mcpInitRequest({ authorization: "Bearer " + evalToken }), store, mcpServices);
  assert.equal(expiredRes.status, 401);
});

test("valid personal and evaluation tokens authenticate and never expose raw tokens", async () => {
  const { store } = createMemoryStore();
  const { pat } = await signupAndMintPersonal(store, "pat@example.test", "Mumbai", 450);

  const evalRes = await handleAccount(
    jsonPost("/api/eval/token", { city: "Delhi", diet: "jain", allergens: ["dairy"], budget: 600 }),
    "eval",
    store
  );
  assert.equal(evalRes.status, 200);
  const { token: evalToken } = await evalRes.json();

  const patAuth = await authenticateMcpRequest(mcpInitRequest({ authorization: "Bearer " + pat }), store);
  assert.ok(!(patAuth instanceof Response));
  assert.equal(patAuth.tokenKind, "PERSONAL");
  assert.equal(patAuth.identity.id, "pat@example.test");
  assert.equal(patAuth.identity.profile.city, "Mumbai");
  assert.equal(patAuth.authInfo.clientId, "pat@example.test");
  assert.equal(patAuth.authInfo.token, "");

  const evalAuth = await authenticateMcpRequest(mcpInitRequest({ authorization: "Bearer " + evalToken }), store);
  assert.ok(!(evalAuth instanceof Response));
  assert.equal(evalAuth.tokenKind, "EVALUATION");
  assert.equal(evalAuth.identity.profile.city, "Delhi");
  assert.equal(evalAuth.identity.profile.diet, "jain");
  assert.equal(evalAuth.authInfo.token, "");

  for (const token of [pat, evalToken]) {
    const res = await handleMcpRequest(mcpInitRequest({ authorization: "Bearer " + token }), store, mcpServices);
    assert.equal(res.status, 200);
  }
});

test("token-kind mismatches are rejected", async () => {
  const { store, sessions } = createMemoryStore();
  const { pat } = await signupAndMintPersonal(store, "mismatch@example.test", "Pune");
  const evalRes = await handleAccount(
    jsonPost("/api/eval/token", { city: "Pune", diet: "veg", allergens: [], budget: 400 }),
    "eval",
    store
  );
  const { token: evalToken } = await evalRes.json();

  // Corrupt stored token kinds to simulate a mismatch between prefix and DB kind.
  sessions.get(digest(pat))!.kind = "EVALUATION";
  sessions.get(digest(evalToken))!.kind = "PERSONAL";

  assert.equal((await handleMcpRequest(mcpInitRequest({ authorization: "Bearer " + pat }), store, mcpServices)).status, 401);
  assert.equal((await handleMcpRequest(mcpInitRequest({ authorization: "Bearer " + evalToken }), store, mcpServices)).status, 401);
});

test("database failures and unavailable accounts fail closed without leaking internals", async () => {
  const { store } = createMemoryStore();
  const { pat } = await signupAndMintPersonal(store, "db-fail@example.test", "Pune");

  store.resolve = async () => {
    throw new Error("postgresql://user:supersecret@db.internal:5432/neondb connection failed");
  };
  const dbRes = await handleMcpRequest(mcpInitRequest({ authorization: "Bearer " + pat }), store, mcpServices);
  assert.equal(dbRes.status, 503);
  assert.match(dbRes.headers.get("cache-control") ?? "", /no-store/);
  const dbBody = await dbRes.text();
  assert.doesNotMatch(dbBody, /supersecret|db\.internal|postgresql|5432|neondb/i);

  store.resolve = async () => {
    throw new Error("Missing account preferences");
  };
  const unavailableRes = await handleMcpRequest(mcpInitRequest({ authorization: "Bearer " + pat }), store, mcpServices);
  assert.equal(unavailableRes.status, 401);
  assert.match(unavailableRes.headers.get("www-authenticate") ?? "", /^Bearer\b/);
});

test("authenticated identity stays isolated across users and ignores client-supplied user IDs", async () => {
  const { store } = createMemoryStore();
  const first = await signupAndMintPersonal(store, "one@example.test", "Bengaluru", 300);
  const second = await signupAndMintPersonal(store, "two@example.test", "Hyderabad", 700);
  const evalRes = await handleAccount(
    jsonPost("/api/eval/token", { city: "Chennai", diet: "eggetarian", allergens: ["soy"], budget: 550 }),
    "eval",
    store
  );
  const { token: evalToken } = await evalRes.json();

  const seenDigests: Array<{ hash: string; kind: string }> = [];
  const originalResolve = store.resolve.bind(store);
  store.resolve = async (hash, kind) => {
    seenDigests.push({ hash, kind });
    return originalResolve(hash, kind);
  };

  const reqA = new Request(origin + "/mcp", {
    method: "POST",
    headers: { authorization: "Bearer " + first.pat, "content-type": "application/json" },
    body: JSON.stringify({ userId: "two@example.test" })
  });
  const reqB = new Request(origin + "/mcp", {
    method: "POST",
    headers: { authorization: "Bearer " + second.pat, "content-type": "application/json" },
    body: JSON.stringify({ userId: "one@example.test" })
  });
  const reqC = new Request(origin + "/mcp", {
    method: "POST",
    headers: { authorization: "Bearer " + evalToken, "content-type": "application/json" },
    body: JSON.stringify({ userId: "one@example.test" })
  });

  const [authA, authB, authC] = await Promise.all([
    authenticateMcpRequest(reqA, store),
    authenticateMcpRequest(reqB, store),
    authenticateMcpRequest(reqC, store)
  ]);

  assert.ok(!(authA instanceof Response) && authA.identity.id === "one@example.test");
  assert.ok(!(authB instanceof Response) && authB.identity.id === "two@example.test");
  assert.ok(!(authC instanceof Response) && authC.identity.profile.city === "Chennai");
  assert.notEqual(authA.identity.id, authB.identity.id);
  assert.notEqual(authA.identity.id, authC.identity.id);
  assert.equal(seenDigests[0].hash, digest(first.pat));
  assert.equal(seenDigests[1].hash, digest(second.pat));
  assert.equal(seenDigests[2].hash, digest(evalToken));
});

const evalProfile = { city: "Bengaluru" as const, diet: "veg" as const, allergens: ["peanut"] as const, budgetPaise: 30000, deliveryAddress: "Bengaluru Gate 1", maxDeliveryMinutes: null };

async function mintDelegatedEvalCredential(store: AccountStore, users: Map<string, unknown>, sessions: Map<string, Record<string, unknown>>) {
  const pat = "pat_" + randomBytes(32).toString("base64url");
  const patHash = digest(pat);
  const evalToken = "eval_" + randomBytes(32).toString("base64url");
  await store.evaluate(evalProfile as never, {
    kind: "EVALUATION",
    tokenHash: digest(evalToken),
    expiresAt: new Date(Date.now() + 60 * 60 * 1000)
  });
  const userId = [...users.keys()].filter((key) => key.startsWith("eval-user-")).pop()!;
  const info = await store.createPersonal(userId, {
    kind: "PERSONAL",
    tokenHash: patHash,
    expiresAt: new Date(Date.now() + 60 * 1000)
  }, "Genie chat");
  sessions.set(patHash, {
    ...sessions.get(patHash),
    id: userId,
    info,
    expiresAt: new Date(Date.now() + 60 * 1000)
  });
  return { userId, pat, info };
}

test("delegated evaluation credential authenticates to MCP", async () => {
  const { store, users, sessions } = createMemoryStore();
  const { pat } = await mintDelegatedEvalCredential(store, users, sessions);
  const res = await handleMcpRequest(mcpInitRequest({ authorization: "Bearer " + pat }), store, mcpServices);
  assert.equal(res.status, 200);
});

test("expired delegated evaluation credential is rejected", async () => {
  const { store, users, sessions } = createMemoryStore();
  const { pat } = await mintDelegatedEvalCredential(store, users, sessions);
  const expiredHash = digest(pat);
  sessions.get(expiredHash)!.expiresAt = new Date(Date.now() - 1000);
  const res = await handleMcpRequest(mcpInitRequest({ authorization: "Bearer " + pat }), store, mcpServices);
  assert.equal(res.status, 401);
});

test("revoked delegated evaluation credential is rejected", async () => {
  const { store, users, sessions } = createMemoryStore();
  const { pat, userId, info } = await mintDelegatedEvalCredential(store, users, sessions);
  assert.equal(await store.revokePersonal(userId, info.id), true);
  const res = await handleMcpRequest(mcpInitRequest({ authorization: "Bearer " + pat }), store, mcpServices);
  assert.equal(res.status, 401);
});

test("delegated evaluation credential cannot resolve to another account", async () => {
  const { store, users, sessions } = createMemoryStore();
  const first = await mintDelegatedEvalCredential(store, users, sessions);
  await mintDelegatedEvalCredential(store, users, sessions);
  const resolved = await store.resolve(digest(first.pat), "PERSONAL");
  assert.equal(resolved?.id, first.userId);
});

test("invalid delegated evaluation credential is rejected", async () => {
  const { store } = createMemoryStore();
  const res = await handleMcpRequest(mcpInitRequest({ authorization: "Bearer pat_" + randomBytes(32).toString("base64url") }), store, mcpServices);
  assert.equal(res.status, 401);
});

test("normal user MCP authentication still works", async () => {
  const { store } = createMemoryStore();
  const { pat } = await signupAndMintPersonal(store, "normal@example.test", "Pune");
  const res = await handleMcpRequest(mcpInitRequest({ authorization: "Bearer " + pat }), store, mcpServices);
  assert.equal(res.status, 200);
});
