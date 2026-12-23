import assert from "node:assert/strict";
import test from "node:test";
import { releaseStep, releaseTarget } from "../scripts/release-target.ts";

function pair(endpoint: string) {
  const direct = "postgresql://example:test@" + endpoint + ".region.neon.tech/neondb?sslmode=require&channel_binding=require";
  return { DIRECT_URL: direct, DATABASE_URL: direct.replace(endpoint + ".", endpoint + "-pooler.") };
}

const dev = pair("ep-dev");
const prod = pair("ep-live");
const target = "ep-live/neondb";

test("release preview needs a separate matching pooled and direct Neon pair", () => {
  assert.equal(releaseTarget(dev, prod).target, target);
  assert.throws(() => releaseTarget(dev, dev));
  assert.throws(() => releaseTarget(dev, { DIRECT_URL: prod.DIRECT_URL, DATABASE_URL: dev.DATABASE_URL }));
  assert.throws(() => releaseTarget(dev, { ...prod, DATABASE_URL: prod.DATABASE_URL.replace("example:", "other:") }));
  assert.throws(() => releaseTarget(dev, { ...prod, DATABASE_URL: prod.DATABASE_URL.replace("neondb", "other") }));
  assert.throws(() => releaseTarget({}, prod));
  assert.throws(() => releaseTarget(dev, {}));
});

test("reject URL overrides, duplicate options and insecure release connections", () => {
  for (const value of [prod.DIRECT_URL.replace("require", "disable"), prod.DIRECT_URL + "&sslmode=disable",
    prod.DIRECT_URL + "&host=other", prod.DIRECT_URL.replace("test@", "@"), prod.DIRECT_URL + "#fragment"]) {
    assert.throws(() => releaseTarget(dev, { ...prod, DIRECT_URL: value }));
  }
});

test("only explicit scoped migrate and seed steps allow writes", () => {
  assert.equal(releaseStep([], target), "preview");
  assert.equal(releaseStep(["status"], target), "status");
  for (const operation of ["migrate", "seed"]) {
    assert.equal(releaseStep([operation, "--target=" + target], target), operation);
    for (const args of [[operation], [operation, "--target=ep-dev/neondb"],
      [operation, "--target=" + target, "--force"], ["reset", "--target=" + target]]) {
      assert.throws(() => releaseStep(args, target));
    }
  }
});
