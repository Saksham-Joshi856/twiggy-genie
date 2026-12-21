import assert from "node:assert/strict";
import { handleSearch } from "../src/app/api/search/handler.ts";
import { loadCatalogue } from "../src/commerce/catalogue.ts";

const lunch = {
  city: "Bengaluru", diet: "veg", allergens: ["peanut"], budgetRupees: "300.00",
  budgetMode: "under", maxMinutes: 30, minSpice: 4
};
const demo = [
  ["D2114", 27200, 20], ["D0618", 27200, 26],
  ["D2421", 28600, 26], ["D1815", 27200, 28]
];
const broad = { minSpice: 0, maxMinutes: 90, budgetRupees: "1000", allergens: [] };
const cases: [string, Partial<typeof lunch> & { quantity?: number; dishName?: string }][] = [
  ["30 minutes", {}],
  ["25 minutes", { maxMinutes: 25 }],
  ["no matches", { maxMinutes: 1 }],
  ["strict budget", { budgetRupees: "272" }],
  ["inclusive budget", { budgetRupees: "272", budgetMode: "upTo" }],
  ["one paisa more", { budgetRupees: "272.01" }],
  ["Jain", { ...broad, diet: "jain" }],
  ["eggetarian", { ...broad, diet: "eggetarian" }],
  ["all food kinds", { ...broad, diet: "nonveg" }],
  ["allergen aliases", { ...broad, allergens: ["soya", "milk", "tree nuts"] }],
  ["name and quantity", { ...broad, dishName: "dosa", quantity: 2 }]
];

let stage = "local setup";
async function verify() {
  const port = Number(process.argv[2] ?? 3000);
  assert(Number.isInteger(port) && port > 0 && port <= 65535);
  const url = "http://127.0.0.1:" + port + "/api/search";
  const catalogue = loadCatalogue();
  for (const [label, changes] of cases) {
    stage = label;
    const options = {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...lunch, ...changes })
    };
    const offline = await handleSearch(new Request(url, options), async () => catalogue);
    const live = await fetch(url, { ...options, redirect: "error", signal: AbortSignal.timeout(30_000) });
    assert.equal(offline.status, 200);
    assert.equal(live.status, 200);
    const data = await live.json();
    assert.deepEqual(data, await offline.json());
    if (label === "30 minutes" || label === "25 minutes") {
      const rows = data.results.map((row: { dishId: string; totalPaise: number; etaMinutes: number }) =>
        [row.dishId, row.totalPaise, row.etaMinutes]);
      assert.deepEqual(rows, label === "30 minutes" ? demo : demo.slice(0, 1));
      console.log(rows);
    }
    console.log(label, "PASS", data.results.length);
  }
}

await verify().catch(() => {
  console.error("Search parity failed during " + stage + ". Check local v1 files and the running development app.");
  process.exitCode = 1;
});
