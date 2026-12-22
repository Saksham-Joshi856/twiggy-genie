import test from "node:test";
import assert from "node:assert/strict";
import { batchSize, dishResults } from "../src/app/dish-results.ts";

const matches = Array.from({ length: 46 }, (_, id) => ({ id, totalPaise: 10000 - id }));

test("a 46-dish search shows 12 at first and reaches every match exactly once", () => {
  const first = dishResults(matches, "eta", batchSize);
  assert.equal(first.summary, "Showing 12 of 46 dishes");
  assert.deepEqual(first.rows, matches.slice(0, 12));
  for (const [batch, remaining] of [[1, 34], [2, 22], [3, 10], [4, 0]]) {
    assert.equal(dishResults(matches, "eta", batch * batchSize).remaining, remaining);
  }
  assert.deepEqual(dishResults(matches, "eta", 48).rows, matches);
});

test("sorting includes unseen matches and leaves the original ETA order intact", () => {
  const cheapest = dishResults(matches, "price", batchSize);
  assert.equal(cheapest.rows[0].id, 45);
  assert.equal(dishResults(matches, "eta", batchSize).rows[0].id, 0);
});

test("empty, single and full batches need no more button", () => {
  for (const count of [0, 1, batchSize]) {
    const result = dishResults(matches.slice(0, count), "eta", batchSize);
    assert.equal(result.remaining, 0);
    assert.equal(result.summary, count === 1 ? "1 dish found" : count + " dishes found");
  }
});
