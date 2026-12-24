import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport, StreamableHTTPError } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { LATEST_PROTOCOL_VERSION } from "@modelcontextprotocol/sdk/types.js";
import { handleAccount } from "../src/auth/handlers.ts";
import type { AccountStore, Identity, Session, TokenInfo } from "../src/auth/store.ts";
import { handleMcpRequest } from "../src/mcp/handler.ts";
import { MCP_SERVER_NAME, MCP_SERVER_VERSION } from "../src/mcp/server.ts";
import { catalogueServices } from "./mcp-fixture.ts";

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
      const id = "eval-" + users.size;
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

  return { store };
}

const origin = "https://example.test";
const mcpUrl = new URL(origin + "/mcp");
const mcpServices = catalogueServices();

async function issueEvalToken(store: AccountStore, city = "Pune") {
  const res = await handleAccount(
    new Request(origin + "/api/eval/token", {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ city, diet: "veg", allergens: ["peanut"], budget: 500 })
    }),
    "eval",
    store
  );
  assert.equal(res.status, 200);
  const { token } = await res.json();
  return token as string;
}

function createSdkClient(store: AccountStore, token?: string) {
  const observed: Response[] = [];
  const client = new Client({ name: "sdk-test-client", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(mcpUrl, {
    requestInit: token ? { headers: { authorization: "Bearer " + token } } : undefined,
    fetch: async (input, init) => {
      const req = new Request(input, init);
      const res = await handleMcpRequest(req, store, mcpServices);
      observed.push(res.clone());
      return res;
    }
  });
  return { client, transport, observed };
}

function postMcpRaw(
  rawBody: string,
  headers: Record<string, string> = {},
  url = origin + "/mcp"
) {
  return new Request(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...headers
    },
    body: rawBody
  });
}

test("official SDK client completes initialize, ping, tools/list and stateless close", async () => {
  const { store } = createMemoryStore();
  const token = await issueEvalToken(store);
  const { client, transport, observed } = createSdkClient(store, token);

  await client.connect(transport);
  assert.equal(transport.sessionId, undefined);
  assert.deepEqual(client.getServerVersion(), {
    name: MCP_SERVER_NAME,
    version: MCP_SERVER_VERSION
  });
  assert.ok(client.getServerCapabilities()?.tools !== undefined);

  const pingResult = await client.ping();
  assert.deepEqual(pingResult, {});

  const toolsResult = await client.listTools();
  assert.deepEqual(toolsResult.tools.map(tool => tool.name), [
    "search_restaurants", "get_menu", "add_to_cart", "view_cart", "preview_order", "place_order",
    "track_order", "cancel_order"
  ]);
  assert.ok(toolsResult.tools.every(tool => tool.outputSchema));

  // Calling an unregistered tool still returns an MCP tool error, not fake results.
  const callResult = await client.callTool({ name: "rate_order", arguments: {} });
  assert.equal(callResult.isError, true);
  assert.match(JSON.stringify(callResult.content), /not found/i);

  // DELETE in stateless mode returns 405, which SDK terminateSession handles cleanly if a sessionId existed.
  await transport.close();
  await client.close();

  // Initialize (200), notifications/initialized (202), GET probe (405), ping (200), tools/list (200), tools/call (200)
  assert.equal(observed[0].status, 200);
  assert.equal(observed[1].status, 202);
  assert.equal(observed[2].status, 405);
  for (const res of observed) {
    assert.equal(res.headers.get("mcp-session-id"), null);
    assert.match(res.headers.get("cache-control") ?? "", /no-store/);
    assert.match(res.headers.get("cache-control") ?? "", /private/);
  }
});

test("protocol version negotiation, initialized notification and version header validation", async () => {
  const { store } = createMemoryStore();
  const token = await issueEvalToken(store);
  const auth = { authorization: "Bearer " + token };

  for (const requested of ["2025-11-25", "2025-03-26"]) {
    const res = await handleMcpRequest(
      postMcpRaw(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {
            protocolVersion: requested,
            capabilities: {},
            clientInfo: { name: "raw-client", version: "1.0.0" }
          }
        }),
        auth
      ),
      store,
      mcpServices
    );
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "application/json");
    assert.match(res.headers.get("cache-control") ?? "", /no-store/);
    const body = await res.json();
    assert.equal(body.result.protocolVersion, requested);
    assert.deepEqual(body.result.serverInfo, {
      name: MCP_SERVER_NAME,
      version: MCP_SERVER_VERSION
    });
  }

  // Unsupported requested protocol version falls back to server's latest supported version.
  const fallbackRes = await handleMcpRequest(
    postMcpRaw(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "initialize",
        params: {
          protocolVersion: "2099-01-01",
          capabilities: {},
          clientInfo: { name: "future-client", version: "1.0.0" }
        }
      }),
      auth
    ),
    store,
    mcpServices
  );
  assert.equal(fallbackRes.status, 200);
  assert.equal((await fallbackRes.json()).result.protocolVersion, LATEST_PROTOCOL_VERSION);

  // Initialized notification returns 202 Accepted with no-store cache headers.
  const notifRes = await handleMcpRequest(
    postMcpRaw(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }), auth),
    store,
    mcpServices
  );
  assert.equal(notifRes.status, 202);
  assert.match(notifRes.headers.get("cache-control") ?? "", /no-store/);

  // Unsupported MCP-Protocol-Version header on subsequent request returns 400.
  const badProtoHeader = await handleMcpRequest(
    postMcpRaw(JSON.stringify({ jsonrpc: "2.0", id: 3, method: "ping" }), {
      ...auth,
      "mcp-protocol-version": "1999-01-01"
    }),
    store,
    mcpServices
  );
  assert.equal(badProtoHeader.status, 400);
  assert.match(badProtoHeader.headers.get("cache-control") ?? "", /no-store/);
});

test("unauthenticated SDK client and raw requests are rejected with 401", async () => {
  const { store } = createMemoryStore();
  const { client, transport } = createSdkClient(store);

  await assert.rejects(
    () => client.connect(transport),
    err => err instanceof StreamableHTTPError && err.code === 401
  );
  await transport.close();

  for (const method of ["GET", "POST", "DELETE", "PUT"]) {
    const res = await handleMcpRequest(new Request(mcpUrl, { method }), store, mcpServices);
    assert.equal(res.status, 401);
    assert.equal(res.headers.get("www-authenticate"), "Bearer");
    assert.match(res.headers.get("cache-control") ?? "", /no-store/);
  }
});

test("malformed JSON-RPC payloads, content types and unknown methods preserve SDK error semantics", async () => {
  const { store } = createMemoryStore();
  const token = await issueEvalToken(store);
  const auth = { authorization: "Bearer " + token };

  // Invalid JSON
  const badJson = await handleMcpRequest(postMcpRaw("{not json", auth), store, mcpServices);
  assert.equal(badJson.status, 400);
  assert.equal(badJson.headers.get("content-type"), "application/json");
  assert.match(badJson.headers.get("cache-control") ?? "", /no-store/);
  assert.equal((await badJson.json()).error.code, -32700);

  // Valid JSON but invalid JSON-RPC envelope
  const badEnvelope = await handleMcpRequest(postMcpRaw(JSON.stringify({ hello: "world" }), auth), store, mcpServices);
  assert.equal(badEnvelope.status, 400);
  assert.equal((await badEnvelope.json()).error.code, -32700);

  // Wrong Content-Type
  const badType = await handleMcpRequest(
    new Request(mcpUrl, {
      method: "POST",
      headers: {
        ...auth,
        "content-type": "text/plain",
        accept: "application/json, text/event-stream"
      },
      body: "{}"
    }),
    store,
    mcpServices
  );
  assert.equal(badType.status, 415);

  // Missing Accept: text/event-stream
  const badAccept = await handleMcpRequest(
    new Request(mcpUrl, {
      method: "POST",
      headers: {
        ...auth,
        "content-type": "application/json",
        accept: "application/json"
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" })
    }),
    store,
    mcpServices
  );
  assert.equal(badAccept.status, 406);

  // Unknown JSON-RPC method returns -32601 Method not found
  const unknownMethod = await handleMcpRequest(
    postMcpRaw(JSON.stringify({ jsonrpc: "2.0", id: 9, method: "nonexistent/method" }), auth),
    store,
    mcpServices
  );
  assert.equal(unknownMethod.status, 200);
  const unknownBody = await unknownMethod.json();
  assert.equal(unknownBody.id, 9);
  assert.equal(unknownBody.error.code, -32601);
});

test("authenticated GET, DELETE and unsupported HTTP methods return 405 with Allow: POST", async () => {
  const { store } = createMemoryStore();
  const token = await issueEvalToken(store);
  const auth = { authorization: "Bearer " + token };

  for (const method of ["GET", "DELETE", "PUT", "PATCH"]) {
    const res = await handleMcpRequest(
      new Request(mcpUrl, {
        method,
        headers: { ...auth, accept: "text/event-stream" }
      }),
      store,
      mcpServices
    );
    assert.equal(res.status, 405);
    assert.equal(res.headers.get("allow"), "POST");
    assert.equal(res.headers.get("content-type"), "application/json");
    assert.match(res.headers.get("cache-control") ?? "", /no-store/);
    const body = await res.json();
    assert.equal(body.error.code, -32000);
  }
});

test("Origin validation permits non-browser and same-origin requests and blocks foreign origins", async () => {
  const { store } = createMemoryStore();
  const token = await issueEvalToken(store);
  const auth = { authorization: "Bearer " + token };
  const ping = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" });

  // No Origin header (CLI / server-to-server MCP client)
  assert.equal((await handleMcpRequest(postMcpRaw(ping, auth), store, mcpServices)).status, 200);

  // Same origin over HTTPS
  assert.equal(
    (await handleMcpRequest(postMcpRaw(ping, { ...auth, origin: "https://example.test" }), store, mcpServices)).status,
    200
  );

  // Localhost proxy where Next binds 127.0.0.1:3000 behind Host: localhost:3000
  assert.equal(
    (
      await handleMcpRequest(
        postMcpRaw(ping, { ...auth, host: "localhost:3000", origin: "http://localhost:3000" }, "http://127.0.0.1:3000/mcp"),
        store,
        mcpServices
      )
    ).status,
    200
  );

  // Vercel TLS termination (x-forwarded-proto: https)
  assert.equal(
    (
      await handleMcpRequest(
        postMcpRaw(
          ping,
          {
            ...auth,
            host: "twiggy-genie-ebon.vercel.app",
            "x-forwarded-proto": "https",
            origin: "https://twiggy-genie-ebon.vercel.app"
          },
          "http://127.0.0.1:3000/mcp"
        ),
        store,
        mcpServices
      )
    ).status,
    200
  );

  // Disallowed origins must fail with 403 before auth or protocol handling
  for (const badOrigin of [
    "https://evil.example",
    "http://localhost:8000",
    "http://localhost.example.test:3000",
    "null",
    "ftp://example.test",
    "https://example.test/extra",
    "https://user:pass@example.test"
  ]) {
    const res = await handleMcpRequest(
      postMcpRaw(ping, { ...auth, origin: badOrigin }),
      store,
      mcpServices
    );
    assert.equal(res.status, 403);
    assert.match(res.headers.get("cache-control") ?? "", /no-store/);
  }
});

test("independent stateless requests execute without session state", async () => {
  const { store } = createMemoryStore();
  const tokenA = await issueEvalToken(store, "Bengaluru");
  const tokenB = await issueEvalToken(store, "Mumbai");

  // Direct standalone ping and tools/list without prior initialize on a fresh server instance
  const [pingRes, listRes] = await Promise.all([
    handleMcpRequest(
      postMcpRaw(JSON.stringify({ jsonrpc: "2.0", id: 10, method: "ping" }), {
        authorization: "Bearer " + tokenA,
        "mcp-protocol-version": "2025-11-25"
      }),
      store,
      mcpServices
    ),
    handleMcpRequest(
      postMcpRaw(JSON.stringify({ jsonrpc: "2.0", id: 20, method: "tools/list" }), {
        authorization: "Bearer " + tokenB,
        "mcp-protocol-version": "2025-11-25"
      }),
      store,
      mcpServices
    )
  ]);

  assert.equal(pingRes.status, 200);
  assert.equal(pingRes.headers.get("mcp-session-id"), null);
  assert.deepEqual(await pingRes.json(), { jsonrpc: "2.0", id: 10, result: {} });

  assert.equal(listRes.status, 200);
  assert.equal(listRes.headers.get("mcp-session-id"), null);
  const listBody = await listRes.json();
  assert.equal(listBody.id, 20);
  assert.deepEqual(listBody.result.tools.map((tool: { name: string }) => tool.name), [
    "search_restaurants", "get_menu", "add_to_cart", "view_cart", "preview_order", "place_order",
    "track_order", "cancel_order"
  ]);
});
