import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { test } from "node:test";
import { promisify } from "node:util";

function smoke(base: string, ...args: string[]) {
  return promisify(execFile)(process.execPath, ["scripts/smoke.ts", ...args], {
    env: { ...process.env, BASE_URL: base }, timeout: 15000
  });
}

test("smoke checks reject credentials, non-local HTTP and unknown flags before making requests", async () => {
  for (const base of ["https://name:private@example.test", "http://example.test", "https://example.test/?key=private"]) {
    await assert.rejects(smoke(base), { code: 1, stderr: /^FAIL Set BASE_URL [^:]+\n$/ });
  }
  await assert.rejects(smoke("http://localhost", "--place"), { code: 1, stderr: /^FAIL Use only/ });
});

test("a failed search stops the smoke check before login or checkout and hides the body", async t => {
  const paths: string[] = [];
  const server = createServer((req, res) => {
    paths.push(req.url ?? "");
    res.writeHead(503).end("private details");
  });
  t.after(() => { server.close(); });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  await assert.rejects(smoke("http://127.0.0.1:" + address.port, "--place-demo"), {
    code: 1, stderr: "FAIL search returned HTTP 503\n"
  });
  assert.deepEqual(paths, ["/api/search"]);
});
