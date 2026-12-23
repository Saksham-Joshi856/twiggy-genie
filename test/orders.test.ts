import test from "node:test";
import assert from "node:assert/strict";
import { advance, simulationSpeed } from "../src/commerce/orders.ts";

const start = Date.parse("2026-12-23T08:00:00Z");
const at = (ms: number) => new Date(start + ms);
const order = {
  placedAt: at(0), status: "PLACED" as const, etaMinutes: 10, simulationSpeed: 10,
  acceptedAt: null, preparingAt: null, outForDeliveryAt: null, deliveredAt: null, cancelledAt: null
};

test("speed is a positive bounded integer, defaulting to real time", () => {
  for (const input of [undefined, "0", "-1", "1.5", "3e1", "301", " 20", "5s"]) {
    assert.equal(simulationSpeed(input), 1);
  }
  assert.equal(simulationSpeed("60"), 60);
  assert.equal(simulationSpeed("300"), 300);
});

test("10× simulation reaches every stage at the exact millisecond", () => {
  for (const [time, status] of [[0, "PLACED"], [5999, "PLACED"], [6000, "ACCEPTED"],
    [17999, "ACCEPTED"], [18000, "PREPARING"], [41999, "PREPARING"], [42000, "OUT_FOR_DELIVERY"],
    [59999, "OUT_FOR_DELIVERY"], [60000, "DELIVERED"]] as const) {
    const { view } = advance(order, at(time));
    assert.equal(view.status, status);
    assert.equal(view.canCancel, time < 18000);
    assert.equal(view.estimatedDeliveryAt, time < 60000 ? at(60000).toISOString() : null);
  }
});

test("late reads fill missed milestones and never rewrite a delivered order", () => {
  const result = advance(order, at(999999));
  assert.deepEqual(result.view.timeline.map(event => event.at),
    [0, 6000, 18000, 42000, 60000].map(offset => at(offset).toISOString()));
  const saved = { ...order, ...result.change };
  for (const now of [at(0), at(1000000)]) {
    assert.deepEqual(advance(saved, now, true), { change: null, view: result.view });
  }
});

test("cancellation before preparation is final and retries preserve its timestamp", () => {
  for (const time of [0, 5999, 6000, 17999]) {
    const { change, view } = advance(order, at(time), true);
    assert.equal(view.status, "CANCELLED");
    assert.equal(view.canCancel, false);
    assert.equal(view.timeline.length, time < 6000 ? 2 : 3);
    assert.equal(view.timeline.at(-1)?.at, at(time).toISOString());
    assert.equal(view.estimatedDeliveryAt, null);
    assert.deepEqual(advance({ ...order, ...change }, at(90000), true), { change: null, view });
  }
});

test("a stale cancellation advances the order instead of skipping preparation", () => {
  for (const ms of [18000, 42000, 60000]) {
    const attempt = advance(order, at(ms), true);
    assert.deepEqual(attempt, advance(order, at(ms)));
    assert.equal(attempt.change?.cancelledAt, null);
    assert.equal(attempt.view.canCancel, false);
  }
});

test("same-stage reads and clock rollback preserve progress without a write", () => {
  const { change, view } = advance(order, at(42000));
  for (const ms of [0, 48000]) {
    assert.deepEqual(advance({ ...order, ...change }, at(ms), true), { change: null, view });
  }
});

test("zero ETA delivers immediately and fractional milliseconds round up", () => {
  assert.equal(advance({ ...order, etaMinutes: 0 }, at(0), true).view.status, "DELIVERED");
  const uneven = { ...order, etaMinutes: 1, simulationSpeed: 7 };
  assert.equal(advance(uneven, at(8571)).view.status, "OUT_FOR_DELIVERY");
  assert.equal(advance(uneven, at(8572)).view.status, "DELIVERED");
});
