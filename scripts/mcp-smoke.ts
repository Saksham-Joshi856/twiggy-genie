// MCP smoke check for a local or live Twiggy Genie deployment.
// Default mode is non-ordering. --full-lifecycle explicitly authorizes one simulated order and cancellation.
import { randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { z } from "zod";
import {
  cancelOrderOutputSchema,
  cartOutputSchema,
  getMenuOutputSchema,
  placeOrderOutputSchema,
  previewOrderOutputSchema,
  searchRestaurantsOutputSchema,
  trackOrderOutputSchema
} from "../src/mcp/tools.ts";

export const REQUIRED_TOOL_NAMES = [
  "search_restaurants", "get_menu", "add_to_cart", "view_cart", "preview_order", "place_order",
  "track_order", "cancel_order"
] as const;

export const EVALUATION_PROFILE = { city: "Pune", diet: "veg", allergens: ["peanut"], budget: 500 } as const;
const MAX_REQUEST_BYTES = 64 * 1024;
const DEFAULT_TIMEOUT_MS = 15_000;
const MIN_TIMEOUT_MS = 1_000;
const MAX_TIMEOUT_MS = 120_000;
const tokenPattern = /^(?:pat|eval)_[\w-]{43}$/;
const uuidPattern = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

type CartOutput = z.output<typeof cartOutputSchema>;
type MenuOutput = z.output<typeof getMenuOutputSchema>;
type TrackedOutput = z.output<typeof trackOrderOutputSchema>;

export class SmokeFailure extends Error {}

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new SmokeFailure(message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseArgs(args: readonly string[]): { fullLifecycle: boolean } {
  let fullLifecycle = false;
  for (const arg of args) {
    if (arg === "--full-lifecycle" && !fullLifecycle) {
      fullLifecycle = true;
      continue;
    }
    throw new SmokeFailure("Use no flags for the non-ordering check, or use --full-lifecycle.");
  }
  return { fullLifecycle };
}

export function resolveBaseUrl(raw: string | undefined): string {
  const message = "Set BASE_URL to the HTTPS site origin or a local HTTP origin, for example https://twiggy-genie-ebon.vercel.app or http://127.0.0.1:3000.";
  const value = raw?.trim();
  check(value && URL.canParse(value), message);
  const url = new URL(value);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  check(url.protocol === "https:" || (local && url.protocol === "http:"), message);
  check(!url.username && !url.password && url.href === url.origin + "/", message);
  return url.origin;
}

export function resolveTimeout(raw: string | number | undefined): number {
  if (raw === undefined || raw === "") return DEFAULT_TIMEOUT_MS;
  const value = typeof raw === "number" ? raw : /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : NaN;
  check(Number.isSafeInteger(value) && value >= MIN_TIMEOUT_MS && value <= MAX_TIMEOUT_MS,
    "MCP_SMOKE_TIMEOUT_MS must be a whole number from 1000 to 120000.");
  return value;
}

export function validateSuppliedToken(token: string): void {
  check(tokenPattern.test(token), "MCP_SMOKE_TOKEN must be a personal (pat_) or evaluation (eval_) bearer token.");
}

export function redactSecrets(text: string, secrets: readonly string[]): string {
  let result = text;
  for (const secret of secrets) {
    if (secret) result = result.split(secret).join("[redacted]");
  }
  return result
    .replace(/\b(?:pat|eval)_[\w-]{43}\b/g, "[redacted]")
    .replace(/\bord_[\w-]{43}\b/g, "[redacted]")
    .replace(/Bearer\s+[\w.~+/=-]{20,}/gi, "Bearer [redacted]");
}

export type ListedTool = {
  name: string;
  description?: string;
  inputSchema?: unknown;
  outputSchema?: unknown;
};

export function validateToolList(tools: readonly ListedTool[]): void {
  const names = tools.map(tool => tool.name);
  check(names.length === REQUIRED_TOOL_NAMES.length && REQUIRED_TOOL_NAMES.every((name, index) => names[index] === name),
    "tools/list must return exactly these eight tools in order: " + REQUIRED_TOOL_NAMES.join(", ") + ".");
  for (const tool of tools) {
    check(typeof tool.description === "string" && tool.description.trim().length > 0,
      tool.name + " is missing a description.");
    const input = isRecord(tool.inputSchema) ? tool.inputSchema : null;
    check(input?.type === "object" && isRecord(input.properties),
      tool.name + " is missing an object input schema.");
    const output = isRecord(tool.outputSchema) ? tool.outputSchema : null;
    check(output?.type === "object" && isRecord(output.properties),
      tool.name + " is missing an object output schema.");
  }
}

export type SmokeClient = {
  initialize(): Promise<void>;
  listTools(): Promise<{ tools: ListedTool[] }>;
  callTool(name: string, args: Record<string, unknown>): Promise<CallToolResult>;
  close(): Promise<void>;
};

export type SmokeClientFactory = (
  url: URL,
  token: string,
  timeoutMs: number,
  fetchImpl: typeof fetch
) => SmokeClient;

function createTimedFetch(fetchImpl: typeof fetch, timeoutMs: number): typeof fetch {
  return (input, init) => {
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
    return fetchImpl(input, { ...init, signal });
  };
}

function createSdkClient(url: URL, token: string, timeoutMs: number, fetchImpl: typeof fetch): SmokeClient {
  const client = new Client({ name: "twiggy-mcp-smoke", version: "1.0.0" });
  const transportFetch = createTimedFetch(fetchImpl, timeoutMs);
  const transport = new StreamableHTTPClientTransport(url, {
    requestInit: {
      headers: { authorization: "Bearer " + token },
      redirect: "error"
    },
    fetch: (input, init) => transportFetch(input, init)
  });
  let closed = false;
  return {
    initialize: () => client.connect(transport, { timeout: timeoutMs }),
    listTools: async () => {
      const result = await client.listTools(undefined, { timeout: timeoutMs });
      return {
        tools: result.tools.map(tool => ({
          name: tool.name,
          description: tool.description,
          inputSchema: tool.inputSchema,
          outputSchema: tool.outputSchema
        }))
      };
    },
    callTool: async (name, args) =>
      (await client.callTool({ name, arguments: args }, undefined, { timeout: timeoutMs })) as CallToolResult,
    close: async () => {
      if (closed) return;
      closed = true;
      try {
        await transport.close();
      } catch {
        // Cleanup errors must not hide the check result.
      }
      try {
        await client.close();
      } catch {
        // Cleanup errors must not hide the check result.
      }
    }
  };
}

function parseOutput<T>(schema: { parse(value: unknown): T }, value: unknown, label: string): T {
  try {
    return schema.parse(value);
  } catch {
    throw new SmokeFailure(label + " returned an unexpected output shape.");
  }
}

function toolText(result: CallToolResult): string {
  const first = result.content[0];
  return first && first.type === "text" ? first.text : "";
}

async function expectToolOk(client: SmokeClient, name: string, args: Record<string, unknown>) {
  let result: CallToolResult;
  try {
    result = await client.callTool(name, args);
  } catch {
    throw new SmokeFailure(name + " request failed or timed out.");
  }
  check(result.isError !== true, name + " returned a tool error.");
  check(result.structuredContent !== undefined, name + " did not return structuredContent.");
  return result;
}

async function expectInputError(client: SmokeClient, name: string, args: Record<string, unknown>, pattern: RegExp, label: string) {
  let result: CallToolResult;
  try {
    result = await client.callTool(name, args);
  } catch {
    throw new SmokeFailure(label + " request failed or timed out.");
  }
  check(result.isError === true && result.structuredContent === undefined && pattern.test(toolText(result)), label);
}

async function rawRequest(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
  label: string
): Promise<{ status: number; headers: Headers; text: string }> {
  let response: Response;
  try {
    response = await createTimedFetch(fetchImpl, timeoutMs)(url, { ...init, redirect: "error" });
  } catch {
    throw new SmokeFailure(label + " could not connect, timed out or redirected.");
  }
  const text = await response.text().catch(() => "");
  return { status: response.status, headers: response.headers, text };
}

function assertPrivateHeaders(headers: Headers, label: string): void {
  const cache = headers.get("cache-control") ?? "";
  check(/private/i.test(cache) && /no-store/i.test(cache), label + " must set Cache-Control: private, no-store.");
  const vary = (headers.get("vary") ?? "").toLowerCase();
  check(vary.includes("authorization") && vary.includes("origin"), label + " must set Vary: Authorization, Origin.");
}

async function checkHttpBoundary(baseUrl: string, token: string, fetchImpl: typeof fetch, timeoutMs: number, log: (line: string) => void) {
  const url = baseUrl + "/mcp";
  const bearer = "Bearer " + token;
  const jsonHeaders = { "content-type": "application/json", accept: "application/json, text/event-stream" };
  const ping = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" });

  let response = await rawRequest(fetchImpl, url, { method: "POST", headers: jsonHeaders, body: ping }, timeoutMs, "Unauthenticated MCP request");
  check(response.status === 401, "Missing authentication must return HTTP 401.");
  check(/^\s*bearer\b/i.test(response.headers.get("www-authenticate") ?? ""), "Missing authentication must include a Bearer WWW-Authenticate challenge.");
  assertPrivateHeaders(response.headers, "Unauthenticated MCP response");
  log("PASS Missing authentication returns 401 with a Bearer challenge and private no-store headers");

  response = await rawRequest(fetchImpl, url, {
    method: "POST", headers: { ...jsonHeaders, authorization: "Bearer eval_" + "A".repeat(43) }, body: ping
  }, timeoutMs, "Invalid-token MCP request");
  check(response.status === 401, "Invalid bearer token must return HTTP 401.");
  assertPrivateHeaders(response.headers, "Invalid-token MCP response");
  log("PASS Invalid bearer token returns 401");

  response = await rawRequest(fetchImpl, url, {
    method: "POST", headers: { ...jsonHeaders, authorization: "Bearer web_" + "A".repeat(43) }, body: ping
  }, timeoutMs, "Unsupported-token MCP request");
  check(response.status === 401, "Unsupported bearer token type must return HTTP 401.");
  assertPrivateHeaders(response.headers, "Unsupported-token MCP response");
  log("PASS Unsupported bearer token type returns 401");

  response = await rawRequest(fetchImpl, url, {
    method: "POST",
    headers: { ...jsonHeaders, authorization: bearer, origin: "https://foreign.example" },
    body: ping
  }, timeoutMs, "Foreign-Origin MCP request");
  check(response.status === 403, "A foreign Origin must return HTTP 403.");
  check(!response.text.includes(token), "Foreign-Origin MCP response must not echo the bearer token.");
  assertPrivateHeaders(response.headers, "Foreign-Origin MCP response");
  log("PASS Foreign Origin is rejected with 403");

  for (const method of ["GET", "PUT", "DELETE"]) {
    response = await rawRequest(fetchImpl, url, {
      method, headers: { authorization: bearer, accept: "application/json, text/event-stream" }
    }, timeoutMs, method + " MCP request");
    check(response.status === 405 && response.headers.get("allow") === "POST", method + " on /mcp must return 405 with Allow: POST.");
    check(!response.text.includes(token), method + " MCP response must not echo the bearer token.");
    assertPrivateHeaders(response.headers, method + " MCP response");
  }
  log("PASS Unsupported HTTP methods return 405 with Allow: POST");

  response = await rawRequest(fetchImpl, url, {
    method: "POST", headers: { ...jsonHeaders, authorization: bearer }, body: "{not json"
  }, timeoutMs, "Malformed JSON MCP request");
  const malformed = (() => {
    try {
      return JSON.parse(response.text) as unknown;
    } catch {
      return null;
    }
  })();
  check(response.status === 400 && isRecord(malformed) && isRecord(malformed.error) && malformed.error.code === -32700,
    "Malformed JSON must return HTTP 400 with JSON-RPC error -32700.");
  check(!response.text.includes(token), "Malformed-JSON MCP response must not echo the bearer token.");
  assertPrivateHeaders(response.headers, "Malformed-JSON MCP response");
  log("PASS Malformed JSON returns 400 with JSON-RPC parse error -32700");

  const oversizedBody = JSON.stringify({
    jsonrpc: "2.0", id: 99, method: "ping", params: { padding: "x".repeat(70 * 1024) }
  });
  check(oversizedBody.length > MAX_REQUEST_BYTES, "Oversized probe body is too small.");
  response = await rawRequest(fetchImpl, url, {
    method: "POST", headers: { ...jsonHeaders, authorization: bearer }, body: oversizedBody
  }, timeoutMs, "Oversized MCP request");
  check(response.status === 413, "A request body above 64 KiB must return HTTP 413.");
  check(!response.text.includes(token), "Oversized MCP response must not echo the bearer token.");
  assertPrivateHeaders(response.headers, "Oversized MCP response");
  log("PASS Oversized request body returns 413");
}

async function apiRequest(
  fetchImpl: typeof fetch,
  baseUrl: string,
  path: string,
  timeoutMs: number,
  init: RequestInit,
  label: string
): Promise<{ status: number; headers: Headers; data: unknown }> {
  let response: Response;
  try {
    response = await createTimedFetch(fetchImpl, timeoutMs)(baseUrl + path, { ...init, redirect: "error" });
  } catch {
    throw new SmokeFailure(label + " could not connect, timed out or redirected.");
  }
  const text = await response.text().catch(() => "");
  let data: unknown = null;
  try {
    data = text ? (JSON.parse(text) as unknown) : null;
  } catch {
    data = null;
  }
  return { status: response.status, headers: response.headers, data };
}

async function acquireToken(
  baseUrl: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
  supplied: string | undefined,
  secrets: string[]
): Promise<{ token: string; minted: boolean }> {
  if (supplied !== undefined) {
    validateSuppliedToken(supplied);
    secrets.push(supplied);
    return { token: supplied, minted: false };
  }
  const response = await apiRequest(fetchImpl, baseUrl, "/api/eval/token", timeoutMs, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: baseUrl },
    body: JSON.stringify(EVALUATION_PROFILE)
  }, "Evaluation token request");
  check(response.status === 200, "Evaluation token request returned HTTP " + response.status + ".");
  const token = isRecord(response.data) ? response.data.token : undefined;
  check(typeof token === "string" && /^eval_[\w-]{43}$/.test(token), "Evaluation token response was invalid.");
  secrets.push(token);
  return { token, minted: true };
}

function rupeesFromPaise(paise: unknown, label: string): string {
  check(typeof paise === "number" && Number.isSafeInteger(paise) && paise >= 0, label + " has an invalid paise amount.");
  return `${Math.floor(paise / 100)}.${String(paise % 100).padStart(2, "0")}`;
}

function checkRestCartMatches(restCart: unknown, mcpCart: CartOutput, label: string): void {
  check(isRecord(restCart), label + " did not return a cart object.");
  const restaurant = isRecord(restCart.restaurant) ? restCart.restaurant : null;
  const restRestaurantId = typeof restaurant?.id === "string" ? restaurant.id : null;
  check(
    restCart.version === mcpCart.version &&
    restCart.itemCount === mcpCart.itemCount &&
    rupeesFromPaise(restCart.totalPaise, label) === mcpCart.totalRupees &&
    restCart.etaMinutes === mcpCart.etaMinutes &&
    restRestaurantId === (mcpCart.restaurant?.restaurantId ?? null),
    label + " does not match the MCP cart."
  );
  const items = restCart.items;
  check(Array.isArray(items) && items.length === mcpCart.items.length, label + " item list does not match the MCP cart.");
  for (const [index, mcpItem] of mcpCart.items.entries()) {
    const item = items[index];
    check(
      isRecord(item) &&
      item.dishId === mcpItem.dishId &&
      item.quantity === mcpItem.quantity &&
      rupeesFromPaise(item.unitPaise, label) === mcpItem.unitRupees &&
      rupeesFromPaise(item.linePaise, label) === mcpItem.lineRupees,
      label + " item does not match the MCP cart."
    );
  }
}

function checkRestOrderMatches(restOrder: unknown, tracked: TrackedOutput, label: string): void {
  check(isRecord(restOrder), label + " did not return an order object.");
  check(
    restOrder.id === tracked.orderId &&
    restOrder.restaurantId === tracked.restaurant.restaurantId &&
    restOrder.status === tracked.status &&
    restOrder.placedAt === tracked.placedAt &&
    restOrder.etaMinutes === tracked.etaMinutes &&
    restOrder.canCancel === tracked.canCancel &&
    restOrder.estimatedDeliveryAt === tracked.estimatedDeliveryAt &&
    rupeesFromPaise(restOrder.totalPaise, label) === tracked.totalRupees,
    label + " does not match MCP tracking."
  );
  const items = restOrder.items;
  check(Array.isArray(items) && items.length === tracked.items.length, label + " items do not match MCP tracking.");
  for (const [index, mcpItem] of tracked.items.entries()) {
    const item = items[index];
    check(
      isRecord(item) &&
      item.dishId === mcpItem.dishId &&
      item.quantity === mcpItem.quantity &&
      rupeesFromPaise(item.unitPricePaise, label) === mcpItem.unitRupees,
      label + " item does not match MCP tracking."
    );
  }
  const timeline = restOrder.timeline;
  check(Array.isArray(timeline) && timeline.length === tracked.timeline.length, label + " timeline does not match MCP tracking.");
  for (const [index, mcpEvent] of tracked.timeline.entries()) {
    const event = timeline[index];
    check(isRecord(event) && event.status === mcpEvent.status && event.at === mcpEvent.at,
      label + " timeline event does not match MCP tracking.");
  }
}

function restTimeline(tracked: TrackedOutput) {
  return tracked.timeline.map(event => event.status + ":" + (event.at ?? "null"));
}

async function runLifecycle(
  client: SmokeClient,
  baseUrl: string,
  token: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
  log: (line: string) => void,
  secrets: string[],
  newId: () => string,
  chosen: { dish: MenuOutput["dishes"][number]; restaurantId: string }
): Promise<{ cancelled: boolean }> {
  const { dish, restaurantId } = chosen;
  const added = parseOutput(cartOutputSchema, await expectToolOk(client, "add_to_cart", {
    dishId: dish.dishId,
    quantity: 1,
    budgetRupees: EVALUATION_PROFILE.budget,
    budgetMode: "upTo",
    maxMinutes: dish.etaMinutes
  }).then(result => result.structuredContent), "add_to_cart");
  check(
    !added.empty &&
    added.itemCount === 1 &&
    added.items.length === 1 &&
    added.items[0]?.dishId === dish.dishId &&
    added.items[0]?.quantity === 1 &&
    added.restaurant?.restaurantId === restaurantId &&
    added.totalRupees === dish.priceRupees,
    "add_to_cart did not persist the selected dish with the temporary limits."
  );
  log("PASS Add to cart with temporary budget and ETA limits");

  const viewed = parseOutput(cartOutputSchema, await expectToolOk(client, "view_cart", {}).then(result => result.structuredContent), "view_cart");
  check(
    viewed.version === added.version &&
    viewed.itemCount === added.itemCount &&
    viewed.totalRupees === added.totalRupees &&
    viewed.items[0]?.dishId === dish.dishId,
    "view_cart does not show the persisted cart."
  );
  log("PASS View persisted cart");

  const restCartEnvelope = await apiRequest(fetchImpl, baseUrl, "/api/cart", timeoutMs, {
    method: "GET", headers: { Authorization: "Bearer " + token, Origin: baseUrl }
  }, "REST cart request");
  check(restCartEnvelope.status === 200, "REST cart request returned HTTP " + restCartEnvelope.status + ".");
  checkRestCartMatches(isRecord(restCartEnvelope.data) ? restCartEnvelope.data.cart : null, viewed, "REST cart");
  log("PASS REST cart matches the MCP cart");

  const preview = parseOutput(previewOrderOutputSchema, await expectToolOk(client, "preview_order", {
    cartVersion: viewed.version
  }).then(result => result.structuredContent), "preview_order");
  secrets.push(preview.confirmationId);
  check(
    preview.state === "preview" &&
    preview.cartVersion === viewed.version &&
    preview.totalRupees === viewed.totalRupees &&
    preview.etaMinutes === viewed.etaMinutes &&
    preview.confirmationsNeeded === viewed.confirmationsNeeded &&
    preview.items.length === 1 &&
    preview.items[0]?.dishId === dish.dishId &&
    preview.restaurant.restaurantId === restaurantId,
    "Preview does not match the saved cart."
  );
  check(preview.confirmationsNeeded === 1, "A cart within the ₹500 evaluation budget must need one approval.");
  log("PASS Preview matches the cart amount and ETA");

  const unapproved = await client.callTool("place_order", {
    confirmationId: preview.confirmationId, approved: false, idempotencyKey: newId()
  });
  check(
    unapproved.isError === true &&
    unapproved.structuredContent === undefined &&
    /Input validation error/i.test(toolText(unapproved)),
    "place_order must reject approved: false."
  );
  const ordersEnvelope = await apiRequest(fetchImpl, baseUrl, "/api/orders", timeoutMs, {
    method: "GET", headers: { Authorization: "Bearer " + token, Origin: baseUrl }
  }, "REST orders request");
  check(ordersEnvelope.status === 200, "REST orders request returned HTTP " + ordersEnvelope.status + ".");
  check(isRecord(ordersEnvelope.data) && Array.isArray(ordersEnvelope.data.orders) && ordersEnvelope.data.orders.length === 0,
    "Insufficient approval created an order.");
  const stillViewed = parseOutput(cartOutputSchema, await expectToolOk(client, "view_cart", {}).then(result => result.structuredContent), "view_cart");
  check(stillViewed.itemCount === 1, "Insufficient approval changed the cart.");
  log("PASS Insufficient approval rejected and no order created");

  const idempotencyKey = newId();
  secrets.push(idempotencyKey);
  const placeArgs = { confirmationId: preview.confirmationId, approved: true, idempotencyKey };
  const placed = parseOutput(placeOrderOutputSchema, await expectToolOk(client, "place_order", placeArgs).then(result => result.structuredContent), "place_order");
  check(placed.state === "placed" && placed.replayed === false && placed.order, "Authorized placement did not create an order.");
  const order = placed.order;
  check(uuidPattern.test(order.orderId), "Placed order ID is not a UUID.");
  secrets.push(order.orderId);
  check(order.totalRupees === preview.totalRupees && order.etaMinutes === preview.etaMinutes,
    "The placed order receipt differs from the preview.");
  log("PASS Simulated order placed from the authorized preview");

  const retried = parseOutput(placeOrderOutputSchema, await expectToolOk(client, "place_order", placeArgs).then(result => result.structuredContent), "place_order retry");
  check(retried.state === "placed" && retried.replayed === true && retried.order?.orderId === order.orderId,
    "A same-key retry did not return the same order.");
  log("PASS Same-key retry returned the same order");

  const tracked = parseOutput(trackOrderOutputSchema, await expectToolOk(client, "track_order", {
    orderId: order.orderId
  }).then(result => result.structuredContent), "track_order");
  check(
    tracked.orderId === order.orderId &&
    tracked.totalRupees === order.totalRupees &&
    tracked.items.length === 1 &&
    tracked.items[0]?.dishId === dish.dishId &&
    tracked.timeline[0]?.status === "PLACED" &&
    tracked.timeline[0]?.at === order.placedAt,
    "track_order did not return the placed order and timeline."
  );
  log("PASS track_order returns the placed order and timeline");

  const restOrderEnvelope = await apiRequest(fetchImpl, baseUrl, "/api/orders/" + order.orderId, timeoutMs, {
    method: "GET", headers: { Authorization: "Bearer " + token, Origin: baseUrl }
  }, "REST order request");
  check(restOrderEnvelope.status === 200, "REST order request returned HTTP " + restOrderEnvelope.status + ".");
  checkRestOrderMatches(isRecord(restOrderEnvelope.data) ? restOrderEnvelope.data.order : null, tracked, "REST order");
  log("PASS REST order response matches MCP tracking");

  const cleared = parseOutput(cartOutputSchema, await expectToolOk(client, "view_cart", {}).then(result => result.structuredContent), "view_cart");
  check(cleared.itemCount === 0 && cleared.items.length === 0, "Cart was not cleared after placement.");
  const clearedRest = await apiRequest(fetchImpl, baseUrl, "/api/cart", timeoutMs, {
    method: "GET", headers: { Authorization: "Bearer " + token, Origin: baseUrl }
  }, "REST cart request");
  check(clearedRest.status === 200, "REST cart request returned HTTP " + clearedRest.status + ".");
  checkRestCartMatches(isRecord(clearedRest.data) ? clearedRest.data.cart : null, cleared, "REST cart");
  log("PASS Cart is cleared in both MCP and REST after placement");

  const beforeCancel = parseOutput(trackOrderOutputSchema, await expectToolOk(client, "track_order", {
    orderId: order.orderId
  }).then(result => result.structuredContent), "track_order");
  if (!beforeCancel.canCancel) {
    log("PASS Cancellation window already closed at status " + beforeCancel.status + "; order left unchanged as reported");
    return { cancelled: false };
  }

  let cancelResult: CallToolResult;
  try {
    cancelResult = await client.callTool("cancel_order", { orderId: order.orderId, confirmed: true });
  } catch {
    throw new SmokeFailure("cancel_order request failed or timed out.");
  }
  if (cancelResult.isError === true) {
    if (toolText(cancelResult).startsWith("Error [TOO_LATE_TO_CANCEL]:")) {
      log("PASS Cancellation closed before the request; order left unchanged as reported");
      return { cancelled: false };
    }
    throw new SmokeFailure("cancel_order returned a tool error.");
  }
  const cancelled = parseOutput(cancelOrderOutputSchema, cancelResult.structuredContent, "cancel_order");
  check(
    cancelled.orderId === order.orderId &&
    cancelled.status === "CANCELLED" &&
    cancelled.canCancel === false &&
    cancelled.estimatedDeliveryAt === null &&
    cancelled.timeline.at(-1)?.status === "CANCELLED" &&
    typeof cancelled.timeline.at(-1)?.at === "string",
    "cancel_order did not return a final cancelled order."
  );
  log("PASS Eligible simulated order cancelled");

  const trackedCancelled = parseOutput(trackOrderOutputSchema, await expectToolOk(client, "track_order", {
    orderId: order.orderId
  }).then(result => result.structuredContent), "track_order cancelled");
  check(
    trackedCancelled.status === "CANCELLED" &&
    trackedCancelled.canCancel === false &&
    restTimeline(trackedCancelled).join("|") === restTimeline(cancelled).join("|"),
    "Tracking the cancelled order returned a different state or timeline."
  );
  log("PASS track_order returns the cancelled order and timeline");

  const repeated = parseOutput(cancelOrderOutputSchema, await expectToolOk(client, "cancel_order", {
    orderId: order.orderId, confirmed: true
  }).then(result => result.structuredContent), "cancel_order repeat");
  const cancelledEvents = repeated.timeline.filter(event => event.status === "CANCELLED");
  check(
    repeated.status === "CANCELLED" &&
    restTimeline(repeated).join("|") === restTimeline(cancelled).join("|") &&
    cancelledEvents.length === 1,
    "Repeated cancellation changed the timeline or added another cancellation event."
  );
  log("PASS Repeated cancellation returned the same order with one cancellation event");
  return { cancelled: true };
}

export type SmokeOptions = {
  baseUrl: string;
  fullLifecycle: boolean;
  token?: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
  createClient?: SmokeClientFactory;
  log?: (line: string) => void;
  newId?: () => string;
  secrets?: string[];
};

export type SmokeResult = { mode: "non-ordering" | "full-lifecycle"; cancelled: boolean };

export async function runSmoke(options: SmokeOptions): Promise<SmokeResult> {
  const secrets = options.secrets ?? [];
  const rawLog = options.log ?? (() => {});
  const log = (line: string) => rawLog(redactSecrets(line, secrets));
  const baseUrl = resolveBaseUrl(options.baseUrl);
  const timeoutMs = resolveTimeout(options.timeoutMs);
  const fetchImpl = options.fetch ?? fetch;
  const newId = options.newId ?? randomUUID;
  const factory = options.createClient ?? createSdkClient;

  let client: SmokeClient | undefined;
  try {
    const { token } = await acquireToken(baseUrl, fetchImpl, timeoutMs, options.token, secrets);
    log("PASS Bearer credential accepted for MCP checks");

    await checkHttpBoundary(baseUrl, token, fetchImpl, timeoutMs, log);

    client = factory(new URL(baseUrl + "/mcp"), token, timeoutMs, fetchImpl);
    try {
      await client.initialize();
    } catch {
      throw new SmokeFailure("MCP initialization failed.");
    }
    log("PASS MCP initialization completed");

    let listed: { tools: ListedTool[] };
    try {
      listed = await client.listTools();
    } catch {
      throw new SmokeFailure("MCP tools/list failed.");
    }
    validateToolList(listed.tools);
    log("PASS tools/list returned exactly eight tools with input and output schemas");

    await expectInputError(client, "search_restaurants", { userId: "spoofed" }, /Input validation error/i,
      "search_restaurants must reject a spoofed userId field.");
    const tooMany = Array.from({ length: 105 }, (_, index) => index);
    await expectInputError(client, "search_restaurants", { extra: tooMany }, /maximum of 100 elements/i,
      "Tool input above 100 elements must be rejected before the tool runs.");
    await expectInputError(client, "get_menu", { restaurantId: "R" + "1".repeat(30) }, /Input validation error/i,
      "get_menu must reject an overlong restaurantId.");
    log("PASS Strict schemas, bounded strings and the 100-element tool input limit reject invalid input");

    const search = parseOutput(searchRestaurantsOutputSchema, await expectToolOk(client, "search_restaurants", {}).then(result => result.structuredContent), "search_restaurants");
    check(search.city === EVALUATION_PROFILE.city, "Search did not use the saved evaluation city.");
    check(search.restaurants.length > 0, "Search returned no eligible restaurants for the evaluation profile.");
    const shop = search.restaurants.find(restaurant => restaurant.dishes.length > 0);
    check(shop, "Search returned no eligible dish for the evaluation profile.");
    check(
      shop.dishes.every(dish => dish.kind === "veg" && !dish.declaredAllergens.includes("peanut")),
      "Search returned a dish that conflicts with the saved diet or declared peanut exclusion."
    );
    log("PASS search_restaurants returned eligible " + search.city + " dishes for the saved profile");

    const menu = parseOutput(getMenuOutputSchema, await expectToolOk(client, "get_menu", {
      restaurantId: shop.restaurantId, limit: 10, offset: 0
    }).then(result => result.structuredContent), "get_menu");
    check(menu.restaurantId === shop.restaurantId && menu.eligibleDishCount > 0 && menu.dishes.length > 0,
      "get_menu did not return the eligible menu for the searched restaurant.");
    check(
      menu.dishes.every(dish => dish.kind === "veg" && !dish.declaredAllergens.includes("peanut")),
      "get_menu returned a dish that conflicts with the saved diet or declared peanut exclusion."
    );
    const dish = menu.dishes.find(item => item.dishId === shop.dishes[0].dishId);
    check(dish, "The selected search dish is missing from its eligible menu.");
    check(dish.priceRupees === shop.dishes[0].priceRupees, "Menu and search price differ for the selected dish.");
    log("PASS get_menu returned the eligible menu for the searched restaurant");

    if (!options.fullLifecycle) {
      log("PASS Non-ordering smoke check complete; no cart, preview, order or cancellation was changed");
      return { mode: "non-ordering", cancelled: false };
    }

    const lifecycle = await runLifecycle(client, baseUrl, token, fetchImpl, timeoutMs, log, secrets, newId, {
      dish, restaurantId: shop.restaurantId
    });
    return { mode: "full-lifecycle", cancelled: lifecycle.cancelled };
  } catch (error) {
    if (error instanceof SmokeFailure) {
      throw new SmokeFailure(redactSecrets(error.message, secrets));
    }
    const detail = error instanceof Error ? error.message.slice(0, 300) : "unknown error";
    throw new SmokeFailure(redactSecrets("Smoke check failed: " + detail, secrets));
  } finally {
    if (client) {
      try {
        await client.close();
      } catch {
        // Cleanup errors must not hide the check result.
      }
    }
  }
}

export type SmokeIO = {
  fetch?: typeof fetch;
  createClient?: SmokeClientFactory;
  log?: (line: string) => void;
  error?: (line: string) => void;
  newId?: () => string;
};

export async function main(
  args: string[] = process.argv.slice(2),
  env: Record<string, string | undefined> = process.env,
  io: SmokeIO = {}
): Promise<number> {
  const secrets: string[] = [];
  const log = io.log ?? (line => console.log(line));
  const errorLog = io.error ?? (line => console.error(line));
  try {
    const parsed = parseArgs(args);
    const baseUrl = resolveBaseUrl(env.BASE_URL);
    const timeoutMs = resolveTimeout(env.MCP_SMOKE_TIMEOUT_MS);
    const supplied = env.MCP_SMOKE_TOKEN?.trim() || undefined;
    if (supplied !== undefined) {
      validateSuppliedToken(supplied);
      secrets.push(supplied);
    }
    log("MCP smoke target: " + baseUrl + "/mcp (" + (parsed.fullLifecycle ? "full lifecycle opted in" : "non-ordering mode") + ")");
    if (supplied === undefined) {
      log("Minting an evaluation account via POST /api/eval/token; this creates database records in the target.");
    } else {
      log("Using the bearer token from MCP_SMOKE_TOKEN (value redacted).");
    }
    await runSmoke({
      baseUrl,
      fullLifecycle: parsed.fullLifecycle,
      ...(supplied !== undefined && { token: supplied }),
      timeoutMs,
      ...(io.fetch !== undefined && { fetch: io.fetch }),
      ...(io.createClient !== undefined && { createClient: io.createClient }),
      log: line => log(redactSecrets(line, secrets)),
      ...(io.newId !== undefined && { newId: io.newId }),
      secrets
    });
    return 0;
  } catch (error) {
    const detail = error instanceof SmokeFailure
      ? error.message
      : "Unexpected smoke error: " + (error instanceof Error ? error.message.slice(0, 300) : "unknown");
    errorLog("FAIL " + redactSecrets(detail, secrets));
    return 1;
  }
}

function isEntryPoint(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    const selfPath = realpathSync(fileURLToPath(import.meta.url));
    const entryPath = realpathSync(entry);
    return process.platform === "win32"
      ? selfPath.toLowerCase() === entryPath.toLowerCase()
      : selfPath === entryPath;
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  void main().then(code => {
    process.exitCode = code;
  });
}

