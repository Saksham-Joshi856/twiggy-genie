import { test } from "node:test";
import assert from "node:assert/strict";
import { POST } from "../src/app/api/search/route.ts";

test("missing catalogue files return HTTP 503 without leaking the filesystem path", async () => {
  // Node runs this file in its own test process. No dataset files are moved.
  const root = process.cwd();
  try {
    process.chdir("test");
    const response = await POST(new Request("http://localhost/api/search", {
      method: "POST",
      body: JSON.stringify({
        city: "Bengaluru", diet: "veg", allergens: [], budgetRupees: 300, maxMinutes: 30, minSpice: 4
      })
    }));
    assert.equal(response.status, 503);
    const body = await response.json();
    assert.equal(body.error.code, "CATALOGUE_UNAVAILABLE");
    assert.ok(!body.error.message.includes(root));
    assert.doesNotMatch(body.error.message, /ENOENT|Error:|stack/i);
  } finally {
    process.chdir(root);
  }
});
