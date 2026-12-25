import assert from "node:assert/strict";
import test from "node:test";
import { assertToolPermitted, BLOCKED_CHAT_TOOLS, McpClientError, PERMITTED_CHAT_TOOLS, REQUIRED_MCP_TOOLS, resolveMcpServerUrl, validateDiscoveredTools } from "../src/mcp/client.ts";

test("resolveMcpServerUrl accepts trusted local and HTTPS endpoints only", () => {
  const local = resolveMcpServerUrl("http://127.0.0.1:3000/mcp");
  assert.equal(local.href, "http://127.0.0.1:3000/mcp");
  const prod = resolveMcpServerUrl("https://twiggy-genie-ebon.vercel.app/mcp");
  assert.equal(prod.href, "https://twiggy-genie-ebon.vercel.app/mcp");
  for (const bad of [undefined, "", "http://example.com/mcp", "https://example.com", "https://example.com/mcp?x=1", "https://user:pass@example.com/mcp", "ftp://localhost/mcp", "https://example.com/other"]) {
    assert.throws(() => resolveMcpServerUrl(bad as string), McpClientError);
  }
});

test("validateDiscoveredTools requires exactly the eight tools with schemas", () => {
  const tools = REQUIRED_MCP_TOOLS.map((name) => ({
    name,
    description: "Tool " + name,
    inputSchema: { type: "object", properties: {} }
  }));
  assert.doesNotThrow(() => validateDiscoveredTools(tools));
  assert.throws(() => validateDiscoveredTools(tools.slice(0, 7)), McpClientError);
  const extra = [...tools, { name: "rate_order", description: "x", inputSchema: { type: "object", properties: {} } }];
  assert.throws(() => validateDiscoveredTools(extra), McpClientError);
  const missingDesc = tools.map((t, i) => i === 0 ? { ...t, description: " " } : t);
  assert.throws(() => validateDiscoveredTools(missingDesc), McpClientError);
  const missingSchema = tools.map((t, i) => i === 0 ? { ...t, inputSchema: { type: "array" } } : t);
  assert.throws(() => validateDiscoveredTools(missingSchema), McpClientError);
});

test("permitted chat tools are the six controlled execution tools", () => {
  assert.deepEqual([...PERMITTED_CHAT_TOOLS].sort(), [
    "add_to_cart", "get_menu", "preview_order", "search_restaurants", "track_order", "view_cart"
  ].sort());
  assert.deepEqual([...BLOCKED_CHAT_TOOLS].sort(), ["cancel_order", "place_order"].sort());
  for (const blocked of BLOCKED_CHAT_TOOLS) {
    assert.throws(() => assertToolPermitted(blocked), McpClientError);
  }
});
