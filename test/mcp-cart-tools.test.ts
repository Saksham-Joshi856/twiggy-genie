import assert from "node:assert/strict";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport, StreamableHTTPError } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { AccountStore } from "../src/auth/store.ts";
import type { CartService } from "../src/commerce/cart.ts";
import { handleCart } from "../src/app/api/cart/handler.ts";
import { handleMcpRequest } from "../src/mcp/handler.ts";
import {
  addToCartInputSchema,
  cartOutputSchema,
  viewCartInputSchema,
  type McpServices
} from "../src/mcp/tools.ts";
import {
  cartForStore,
  createMemoryStore,
  issueEvalToken,
  servicesFor,
  signupPersonalToken,
  testOrigin
} from "./mcp-fixture.ts";

const mcpUrl = new URL(testOrigin + "/mcp");

type ToolResult = CallToolResult;
type CartOutput = ReturnType<typeof cartOutputSchema.parse>;

async function connectClient(
  store: AccountStore,
  token: string,
  services: McpServices = servicesFor(store)
) {
  const client = new Client({ name: "mcp-cart-test", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(mcpUrl, {
    requestInit: { headers: { authorization: "Bearer " + token } },
    fetch: async (input, init) => {
      const request = new Request(input, init);
      return handleMcpRequest(request, store, services);
    }
  });
  await client.connect(transport);
  return { client, transport };
}

async function withClient<T>(
  store: AccountStore,
  token: string,
  run: (client: Client) => Promise<T>,
  services?: McpServices
) {
  const { client, transport } = await connectClient(store, token, services);
  try {
    return await run(client);
  } finally {
    await transport.close();
    await client.close();
  }
}

async function call(client: Client, name: string, args: Record<string, unknown>): Promise<ToolResult> {
  // Cache tool output schemas on the client so structuredContent is validated too.
  await client.listTools();
  return (await client.callTool({ name, arguments: args })) as ToolResult;
}

function textOf(result: ToolResult) {
  const first = result.content[0];
  assert.ok(first && first.type === "text", "expected a text content block");
  return first.text;
}

function expectCart(result: ToolResult): CartOutput {
  assert.notEqual(result.isError, true, "cart tool must succeed: " + textOf(result));
  return cartOutputSchema.parse(result.structuredContent);
}

function expectFailure(result: ToolResult, code: string) {
  assert.equal(result.isError, true);
  const text = textOf(result);
  assert.match(text, new RegExp("\\[" + code + "\\]"));
  assert.equal(result.structuredContent, undefined);
  return text;
}

test("cart tool schemas default quantity, stay strict and reject bypass fields", () => {
  assert.deepEqual(addToCartInputSchema.parse({ dishId: "D0001" }), { dishId: "D0001", quantity: 1 });
  assert.deepEqual(addToCartInputSchema.parse({ dishId: "D0001", quantity: 100 }), { dishId: "D0001", quantity: 100 });
  assert.deepEqual(viewCartInputSchema.parse({}), {});
  for (const bad of [
    { dishId: "D0001", userId: "x" },
    { dishId: "D0001", accountId: "x" },
    { dishId: "D0001", accessToken: "pat_fake" },
    { dishId: "D0001", savedProfile: { diet: "nonveg" } },
    { dishId: "D0001", restaurantId: "R001" },
    { dishId: "D0001", pricePaise: 1 },
    { dishId: "D0001", priceRupees: "1.00" },
    { dishId: "D0001", quantity: 0 },
    { dishId: "D0001", quantity: -1 },
    { dishId: "D0001", quantity: 1.5 },
    { dishId: "D0001", quantity: 101 },
    { dishId: "D0001", quantity: "2" },
    { dishId: "D0001", budgetMode: "over" },
    { dishId: "D0001", budgetRupees: "10.001" },
    { dishId: "D0001", budgetRupees: -1 },
    { dishId: "D0001", maxMinutes: 1441 },
    { dishId: "D0001", diet: "seafood" },
    { dishId: "D0001", allergens: ["nuts"] },
    { dishId: "D0001", allergens: "peanut" }
  ]) {
    assert.equal(addToCartInputSchema.safeParse(bad).success, false, JSON.stringify(bad));
  }
  assert.equal(viewCartInputSchema.safeParse({ userId: "x" }).success, false);
  assert.equal(cartOutputSchema.safeParse({}).success, false);
});

test("view_cart returns an empty cart successfully", async () => {
  const { store } = createMemoryStore();
  const { pat } = await signupPersonalToken(store, "aarav@example.test", {
    city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 300
  });

  await withClient(store, pat, async client => {
    const result = await call(client, "view_cart", {});
    const cart = expectCart(result);
    assert.deepEqual(cart, {
      ok: true,
      currency: "INR",
      empty: true,
      version: 0,
      restaurant: null,
      items: [],
      itemCount: 0,
      totalRupees: "0.00",
      budgetRupees: "300.00",
      remainingRupees: "300.00",
      maxMinutes: 60,
      diet: "veg",
      excludedAllergens: ["peanut"],
      etaMinutes: null,
      confirmationsNeeded: null,
      problem: null
    });
    const text = textOf(result);
    assert.match(text, /saved cart is empty/i);
    assert.match(text, /No order has been placed/i);
  });
});

test("add_to_cart returns the updated cart, persists it and increments on repeat adds", async () => {
  const { store } = createMemoryStore();
  const token = await issueEvalToken(store, {
    city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 2000
  });

  let first: CartOutput;
  await withClient(store, token, async client => {
    const result = await call(client, "add_to_cart", { dishId: "D0001" });
    first = expectCart(result);
    assert.deepEqual(first, {
      ok: true,
      currency: "INR",
      empty: false,
      version: 1,
      restaurant: { restaurantId: "R001", name: "Dosa Corner" },
      items: [{
        dishId: "D0001", name: "Masala Dosa", kind: "veg",
        quantity: 1, unitRupees: "272.00", lineRupees: "272.00"
      }],
      itemCount: 1,
      totalRupees: "272.00",
      budgetRupees: "2000.00",
      remainingRupees: "1728.00",
      maxMinutes: null,
      diet: "veg",
      excludedAllergens: ["peanut"],
      etaMinutes: 10,
      confirmationsNeeded: 1,
      problem: null
    });
    const text = textOf(result);
    assert.match(text, /Added 1 serving of Masala Dosa \(D0001\)/);
    assert.match(text, /Quantity for this dish is now 1/);
    assert.match(text, /does not place an order/i);
    assert.ok(!("unitPaise" in first.items[0]));
  });

  // A new stateless request with the same token reads the same persisted draft.
  await withClient(store, token, async client => {
    assert.deepEqual(expectCart(await call(client, "view_cart", {})), first);

    const second = expectCart(await call(client, "add_to_cart", { dishId: "D0005", quantity: 2 }));
    assert.equal(second.version, 2);
    assert.deepEqual(
      second.items.map(item => [item.dishId, item.quantity, item.unitRupees, item.lineRupees]),
      [["D0001", 1, "272.00", "272.00"], ["D0005", 2, "150.00", "300.00"]]
    );
    assert.equal(second.itemCount, 3);
    assert.equal(second.totalRupees, "572.00");
    assert.equal(second.remainingRupees, "1428.00");
    assert.equal(second.etaMinutes, 10);
    assert.match(textOf(await call(client, "add_to_cart", { dishId: "D0005", quantity: 2 })), /Quantity for this dish is now 4/);

    // Repeating an identical add increments the quantity; it does not set it.
    const draft = expectCart(await call(client, "add_to_cart", { dishId: "D0001" }));
    assert.equal(draft.version, 4);
    const line = draft.items.find(item => item.dishId === "D0001")!;
    assert.equal(line.quantity, 2);
    assert.equal(line.lineRupees, "544.00");
    assert.equal(draft.items.find(item => item.dishId === "D0005")!.quantity, 4);
    assert.equal(draft.itemCount, 6);
    assert.equal(draft.totalRupees, "1144.00");
    assert.equal(draft.etaMinutes, 10);
  });
});

test("saved budget, request budget boundaries and approval count keep rejected carts unchanged", async () => {
  const { store } = createMemoryStore();
  const { pat } = await signupPersonalToken(store, "aarav@example.test", {
    city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 300
  });

  await withClient(store, pat, async client => {
    const added = expectCart(await call(client, "add_to_cart", { dishId: "D0001" }));
    assert.equal(added.version, 1);
    assert.equal(added.remainingRupees, "28.00");
    const text = expectFailure(await call(client, "add_to_cart", { dishId: "D0001" }), "OVER_BUDGET");
    assert.match(text, /dish D0001/);
    assert.match(text, /saved cart was not changed/i);
    assert.deepEqual(expectCart(await call(client, "view_cart", {})), added);
  });

  // Request budget defaults to strict under; upTo is inclusive; budgetMode alone is invalid.
  const strict = await issueEvalToken(store, { city: "Bengaluru", diet: "veg", allergens: [], budget: 1000 });
  await withClient(store, strict, async client => {
    assert.match(
      expectFailure(await call(client, "add_to_cart", { dishId: "D0008", budgetRupees: 300 }), "OVER_BUDGET"),
      /dish D0008/
    );
    assert.match(
      expectFailure(await call(client, "add_to_cart", { dishId: "D0008", budgetMode: "upTo" }), "INVALID_INPUT"),
      /budgetRupees/
    );
    const inclusive = expectCart(await call(client, "add_to_cart", {
      dishId: "D0008", budgetRupees: "300", budgetMode: "upTo"
    }));
    assert.equal(inclusive.totalRupees, "300.00");
    assert.equal(inclusive.budgetRupees, "300.00");
    assert.equal(inclusive.remainingRupees, "0.00");
    // The tighter request limit persists with the draft and still applies later.
    assert.match(expectFailure(await call(client, "add_to_cart", { dishId: "D0008" }), "OVER_BUDGET"), /dish D0008/);
    assert.equal(expectCart(await call(client, "view_cart", {})).version, 1);
  });

  // Request limits cannot raise the saved budget; under ₹272 excludes ₹272 and upTo includes it.
  const exact = await issueEvalToken(store, { city: "Bengaluru", diet: "veg", allergens: [], budget: 300 });
  await withClient(store, exact, async client => {
    assert.match(
      expectFailure(await call(client, "add_to_cart", { dishId: "D0002", budgetRupees: 1000, budgetMode: "upTo" }), "OVER_BUDGET"),
      /dish D0002/
    );
    assert.match(
      expectFailure(await call(client, "add_to_cart", { dishId: "D0013", budgetRupees: 1000, budgetMode: "upTo" }), "OVER_BUDGET"),
      /dish D0013/
    );
    const fits = expectCart(await call(client, "add_to_cart", {
      dishId: "D0001", budgetRupees: 1000, budgetMode: "upTo"
    }));
    assert.equal(fits.budgetRupees, "300.00");
    assert.equal(fits.totalRupees, "272.00");
  });
  const under = await issueEvalToken(store, { city: "Bengaluru", diet: "veg", allergens: [], budget: 1000 });
  await withClient(store, under, async client => {
    assert.match(
      expectFailure(await call(client, "add_to_cart", { dishId: "D0001", budgetRupees: 272, budgetMode: "under" }), "OVER_BUDGET"),
      /dish D0001/
    );
    const inclusive = expectCart(await call(client, "add_to_cart", {
      dishId: "D0001", budgetRupees: "272.00", budgetMode: "upTo"
    }));
    assert.equal(inclusive.remainingRupees, "0.00");
  });

  // Totals above ₹2,000 report the second approval requirement already calculated by quoteCart.
  const big = await issueEvalToken(store, { city: "Bengaluru", diet: "veg", allergens: [], budget: 5000 });
  await withClient(store, big, async client => {
    const seven = expectCart(await call(client, "add_to_cart", { dishId: "D0001", quantity: 7 }));
    assert.equal(seven.totalRupees, "1904.00");
    assert.equal(seven.confirmationsNeeded, 1);
    const eight = expectCart(await call(client, "add_to_cart", { dishId: "D0001" }));
    assert.equal(eight.totalRupees, "2176.00");
    assert.equal(eight.confirmationsNeeded, 2);
    assert.match(textOf(await call(client, "view_cart", {})), /2 explicit approvals/);
  });
});

test("diet, allergen, missing-data, closed, budget, ETA and identifier guardrails reject without mutation", async () => {
  const { store } = createMemoryStore();
  const { pat } = await signupPersonalToken(store, "aarav@example.test", {
    city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 300
  });

  await withClient(store, pat, async client => {
    const rejected: [Record<string, unknown>, string][] = [
      [{ dishId: "D0004" }, "DIET"],
      [{ dishId: "D0003" }, "DIET"],
      [{ dishId: "D0006" }, "ALLERGEN"],
      [{ dishId: "D0007" }, "MISSING_ALLERGEN_DATA"],
      [{ dishId: "D0010" }, "CLOSED"],
      [{ dishId: "D0002" }, "OVER_BUDGET"],
      [{ dishId: "D0013" }, "OVER_BUDGET"],
      [{ dishId: "D0001", maxMinutes: 9 }, "TOO_SLOW"],
      [{ dishId: "D9999" }, "NOT_FOUND"],
      [{ dishId: "d0001" }, "INVALID_INPUT"],
      [{ dishId: "R001" }, "INVALID_INPUT"],
      [{ dishId: "" }, "INVALID_INPUT"],
      [{ dishId: "D00001" }, "INVALID_INPUT"]
    ];
    const empty = expectCart(await call(client, "view_cart", {}));
    for (const [args, code] of rejected) {
      const result = await call(client, "add_to_cart", args);
      const text = expectFailure(result, code);
      assert.match(text, /saved cart was not changed/i, code + " " + JSON.stringify(args));
      assert.deepEqual(expectCart(await call(client, "view_cart", {})), empty);
    }
  });

  // Jain diet only accepts Jain-friendly vegetarian dishes.
  const jain = await issueEvalToken(store, { city: "Bengaluru", diet: "jain", allergens: [], budget: 1000 });
  await withClient(store, jain, async client => {
    assert.match(expectFailure(await call(client, "add_to_cart", { dishId: "D0001" }), "DIET"), /conflicts with your diet/);
    assert.match(expectFailure(await call(client, "add_to_cart", { dishId: "D0021" }), "DIET"), /conflicts with your diet/);
    const ok = expectCart(await call(client, "add_to_cart", { dishId: "D0005" }));
    assert.equal(ok.items[0].dishId, "D0005");
  });

  // Saved dairy exclusion and saved gluten exclusion apply to add_to_cart.
  const { pat: meeraPat } = await signupPersonalToken(store, "meera@example.test", {
    city: "Pune", diet: "jain", allergens: ["dairy"], budget: 500
  });
  await withClient(store, meeraPat, async client => {
    assert.match(expectFailure(await call(client, "add_to_cart", { dishId: "D0012" }), "ALLERGEN"), /contains an allergen/);
    const ok = expectCart(await call(client, "add_to_cart", { dishId: "D0011" }));
    assert.equal(ok.restaurant?.restaurantId, "R004");
    assert.equal(ok.totalRupees, "220.00");
  });
  const gluten = await issueEvalToken(store, { city: "Bengaluru", diet: "veg", allergens: ["gluten"], budget: 1000 });
  await withClient(store, gluten, async client => {
    assert.match(expectFailure(await call(client, "add_to_cart", { dishId: "D0008" }), "ALLERGEN"), /contains an allergen/);
  });
});

test("quantity bounds and malformed fields are rejected before the cart service runs", async () => {
  const { store } = createMemoryStore();
  const token = await issueEvalToken(store, { city: "Bengaluru", diet: "veg", allergens: [], budget: 1000 });
  const base = servicesFor(store);
  const quantities: number[] = [];
  const spy: McpServices = {
    ...base,
    cart: async (userId, action, version) => {
      if (action.type === "add") quantities.push(action.quantity);
      return base.cart(userId, action, version);
    }
  };

  await withClient(store, token, async client => {
    for (const args of [
      { dishId: "D0001", quantity: 0 },
      { dishId: "D0001", quantity: -1 },
      { dishId: "D0001", quantity: 1.5 },
      { dishId: "D0001", quantity: 101 },
      { dishId: "D0001", quantity: "2" },
      { dishId: "D0001", quantity: null },
      { dishId: 123 },
      { dishId: "D0001", budgetRupees: -1 },
      { dishId: "D0001", budgetRupees: "300.001" },
      { dishId: "D0001", budgetMode: "over" },
      { dishId: "D0001", maxMinutes: 1441 },
      { dishId: "D0001", maxMinutes: 1.5 },
      { dishId: "D0001", diet: "seafood" },
      { dishId: "D0001", allergens: ["nuts"] },
      { dishId: "D0001", allergens: "peanut" }
    ]) {
      const result = await call(client, "add_to_cart", args);
      assert.equal(result.isError, true, JSON.stringify(args));
      assert.match(textOf(result), /Input validation error/i);
      assert.equal(result.structuredContent, undefined);
    }
    assert.deepEqual(quantities, []);
    assert.deepEqual(expectCart(await call(client, "view_cart", {})).items, []);

    // 100 is the accepted upper bound; the real budget rule still rejects the total.
    expectFailure(await call(client, "add_to_cart", { dishId: "D0005", quantity: 100 }), "OVER_BUDGET");
    assert.deepEqual(quantities, [100]);
  }, spy);
});

test("a second restaurant is rejected without clearing the existing cart", async () => {
  const { store } = createMemoryStore();
  const token = await issueEvalToken(store, {
    city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 1000
  });

  await withClient(store, token, async client => {
    const first = expectCart(await call(client, "add_to_cart", { dishId: "D0001" }));
    const text = expectFailure(await call(client, "add_to_cart", { dishId: "D0008" }), "MIXED_RESTAURANTS");
    assert.match(text, /one restaurant or clear your cart first/i);
    assert.match(text, /dish D0008/);
    const unchanged = expectCart(await call(client, "view_cart", {}));
    assert.deepEqual(unchanged, first);
    assert.equal(unchanged.restaurant?.restaurantId, "R001");
    assert.deepEqual(unchanged.items.map(item => item.dishId), ["D0001"]);

    const sameShop = expectCart(await call(client, "add_to_cart", { dishId: "D0005" }));
    assert.deepEqual(sameShop.items.map(item => item.dishId), ["D0001", "D0005"]);
  });
});

test("view_cart reports saved-limit changes, problems and signed remaining rupees", async () => {
  const { store, users } = createMemoryStore();
  const id = "aarav@example.test";
  const { pat } = await signupPersonalToken(store, id, {
    city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 300
  });

  await withClient(store, pat, async client => {
    assert.match(
      expectFailure(await call(client, "add_to_cart", { dishId: "D0001", maxMinutes: 9 }), "TOO_SLOW"),
      /dish D0001/
    );
    assert.deepEqual(expectCart(await call(client, "view_cart", {})).items, []);

    const ok = expectCart(await call(client, "add_to_cart", { dishId: "D0001", maxMinutes: 10 }));
    assert.equal(ok.etaMinutes, 10);
    assert.equal(ok.maxMinutes, 10);

    await store.update(id, { ...users.get(id)!.profile, maxDeliveryMinutes: 5 });
    const slow = expectCart(await call(client, "view_cart", {}));
    assert.equal(slow.maxMinutes, 5);
    assert.equal(slow.etaMinutes, null);
    assert.equal(slow.confirmationsNeeded, null);
    assert.deepEqual(slow.problem, {
      code: "TOO_SLOW", reason: "The estimated delivery time exceeds your limit."
    });
    assert.match(textOf(await call(client, "view_cart", {})), /Problem \[TOO_SLOW\]/);

    await store.update(id, { ...users.get(id)!.profile, budgetPaise: 20000, maxDeliveryMinutes: 60 });
    const over = expectCart(await call(client, "view_cart", {}));
    assert.equal(over.budgetRupees, "200.00");
    assert.equal(over.totalRupees, "272.00");
    assert.equal(over.remainingRupees, "-72.00");
    assert.equal(over.etaMinutes, null);
    assert.deepEqual(over.problem, {
      code: "OVER_BUDGET", reason: "That would put the cart over your budget."
    });
  });
});

test("MCP cart tools and the REST cart API read and write the same persisted cart", async () => {
  const { store } = createMemoryStore();
  const { pat } = await signupPersonalToken(store, "shared@example.test", {
    city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 1000
  });
  const services = servicesFor(store);
  const cart: CartService = cartForStore(store);

  const rest = async (method: string, path = "", body?: object) => {
    const response = await handleCart(new Request(testOrigin + "/api/cart" + path, {
      method,
      headers: { authorization: "Bearer " + pat, ...(body && { "content-type": "application/json" }) },
      body: body ? JSON.stringify(body) : undefined
    }), store, cart);
    assert.equal(response.status, 200);
    return await response.json() as {
      cart: {
        version: number;
        itemCount: number;
        totalPaise: number;
        restaurant: { id: string } | null;
        items: { dishId: string; quantity: number; unitPaise: number; linePaise: number }[];
      };
      error?: unknown;
    };
  };

  const empty = await rest("GET");
  assert.equal(empty.cart.itemCount, 0);

  // Add through the existing REST cart API, then read through MCP.
  const restAdded = await rest("POST", "/items", { dishId: "D0001" });
  assert.equal(restAdded.cart.version, 1);
  assert.equal(restAdded.cart.totalPaise, 27200);

  await withClient(store, pat, async client => {
    const viewed = expectCart(await call(client, "view_cart", {}));
    assert.equal(viewed.version, 1);
    assert.equal(viewed.totalRupees, "272.00");
    assert.deepEqual(viewed.items.map(item => item.dishId), ["D0001"]);

    // Add through MCP, then read through the REST cart API.
    const added = expectCart(await call(client, "add_to_cart", { dishId: "D0005" }));
    assert.equal(added.version, 2);
    assert.equal(added.totalRupees, "422.00");
  }, services);

  const after = await rest("GET");
  assert.equal(after.cart.version, 2);
  assert.equal(after.cart.itemCount, 2);
  assert.equal(after.cart.totalPaise, 42200);
  assert.equal(after.cart.restaurant?.id, "R001");
  assert.deepEqual(
    after.cart.items.map(item => [item.dishId, item.quantity, item.linePaise]),
    [["D0001", 1, 27200], ["D0005", 1, 15000]]
  );
  assert.equal(after.error, undefined);
});

test("identity comes only from the token and two users keep separate carts", async () => {
  const { store } = createMemoryStore();
  const aarav = await signupPersonalToken(store, "aarav@example.test", {
    city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 1000
  });
  const meera = await signupPersonalToken(store, "meera@example.test", {
    city: "Pune", diet: "jain", allergens: ["dairy"], budget: 500
  });
  const evalToken = await issueEvalToken(store, {
    city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 1000
  });
  const base = servicesFor(store);
  const seen: string[] = [];
  const tracked: McpServices = {
    ...base,
    cart: async (userId, action, version) => {
      seen.push(userId);
      return base.cart(userId, action, version);
    }
  };

  await withClient(store, aarav.pat, async client => {
    assert.deepEqual(expectCart(await call(client, "view_cart", {})).items, []);
    assert.equal(expectCart(await call(client, "add_to_cart", { dishId: "D0001" })).items[0].dishId, "D0001");
  }, tracked);
  await withClient(store, meera.pat, async client => {
    assert.deepEqual(expectCart(await call(client, "view_cart", {})).items, []);
    assert.equal(expectCart(await call(client, "add_to_cart", { dishId: "D0011" })).items[0].dishId, "D0011");
  }, tracked);
  await withClient(store, evalToken, async client => {
    assert.deepEqual(expectCart(await call(client, "view_cart", {})).items, []);
    assert.equal(expectCart(await call(client, "add_to_cart", { dishId: "D0005" })).items[0].dishId, "D0005");
  }, tracked);
  await withClient(store, aarav.pat, async client => {
    const cart = expectCart(await call(client, "view_cart", {}));
    assert.deepEqual(cart.items.map(item => item.dishId), ["D0001"]);
    assert.equal(cart.version, 1);
  }, tracked);

  // Caller-supplied ownership, token, profile and price fields are rejected and never change the cart.
  await withClient(store, aarav.pat, async client => {
    const before = expectCart(await call(client, "view_cart", {}));
    for (const args of [
      { dishId: "D0005", userId: "meera@example.test" },
      { dishId: "D0005", accountId: "meera@example.test" },
      { dishId: "D0005", accessToken: aarav.pat },
      { dishId: "D0005", savedProfile: { diet: "nonveg" } },
      { dishId: "D0005", restaurantId: "R001" },
      { dishId: "D0005", pricePaise: 1 },
      { dishId: "D0005", priceRupees: "1.00" }
    ]) {
      const result = await call(client, "add_to_cart", args);
      assert.equal(result.isError, true, JSON.stringify(args));
      assert.match(textOf(result), /Input validation error/i);
      assert.equal(result.structuredContent, undefined);
    }
    for (const args of [{ userId: "x" }, { accountId: "x" }, { token: "x" }]) {
      const result = await call(client, "view_cart", args);
      assert.equal(result.isError, true);
      assert.match(textOf(result), /Input validation error/i);
    }
    assert.deepEqual(expectCart(await call(client, "view_cart", {})), before);
  }, tracked);

  // The tools only ever pass the authenticated account ID to the cart service.
  assert.deepEqual([...new Set(seen)].sort(), ["aarav@example.test", "eval-2", "meera@example.test"]);
});

test("cart tools require valid Bearer auth, allow both token kinds, reject bad origins and revoked tokens", async () => {
  const { store } = createMemoryStore();
  const { pat, patInfo } = await signupPersonalToken(store, "aarav@example.test", {
    city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 1000
  });
  const evalToken = await issueEvalToken(store, {
    city: "Bengaluru", diet: "veg", allergens: [], budget: 1000
  });
  const services = servicesFor(store);

  const rawCall = (name: string, args: object, headers: Record<string, string> = {}) =>
    handleMcpRequest(new Request(mcpUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...headers
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } })
    }), store, services);

  for (const result of [
    await rawCall("view_cart", {}),
    await rawCall("add_to_cart", { dishId: "D0001" })
  ]) {
    assert.equal(result.status, 401);
    assert.match(result.headers.get("cache-control") ?? "", /no-store/);
  }

  const unauth = new Client({ name: "unauth-cart", version: "1.0.0" });
  const unauthTransport = new StreamableHTTPClientTransport(mcpUrl, {
    fetch: (input, init) => handleMcpRequest(new Request(input, init), store, services)
  });
  await assert.rejects(
    () => unauth.connect(unauthTransport),
    err => err instanceof StreamableHTTPError && err.code === 401
  );
  await unauthTransport.close();

  // Foreign origin fails before auth or cart access.
  const foreign = await rawCall("add_to_cart", { dishId: "D0001" }, {
    authorization: "Bearer " + pat, origin: "https://evil.example"
  });
  assert.equal(foreign.status, 403);
  assert.match(foreign.headers.get("cache-control") ?? "", /no-store/);

  await withClient(store, evalToken, async client => {
    const cart = expectCart(await call(client, "add_to_cart", { dishId: "D0005" }));
    assert.equal(cart.items[0].dishId, "D0005");
    assert.ok(!JSON.stringify(cart).includes(evalToken));
  }, services);

  assert.equal(await store.revokePersonal("aarav@example.test", patInfo.id), true);
  const revoked = await rawCall("add_to_cart", { dishId: "D0001" }, { authorization: "Bearer " + pat });
  assert.equal(revoked.status, 401);
});

test("cart service failures return a safe CART_UNAVAILABLE error without internal details", async () => {
  const { store } = createMemoryStore();
  const { pat } = await signupPersonalToken(store, "aarav@example.test", {
    city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 300
  });
  const secret = new Error("postgresql://user:secret@db.internal:5432/neondb C:\\private\\path");
  const failing: McpServices = {
    ...servicesFor(store),
    cart: async () => { throw secret; }
  };

  await withClient(store, pat, async client => {
    for (const result of [
      await call(client, "view_cart", {}),
      await call(client, "add_to_cart", { dishId: "D0001" })
    ]) {
      const text = expectFailure(result, "CART_UNAVAILABLE");
      assert.match(text, /Refresh it before trying again/i);
      assert.doesNotMatch(text, /postgresql|secret|db\.internal|5432|neondb|private|path|stack/i);
    }
  }, failing);

  const throwing: McpServices = {
    ...servicesFor(store),
    cart: async () => { throw new Error("raw database path C:\\secret"); }
  };
  await withClient(store, pat, async client => {
    for (const result of [
      await call(client, "view_cart", {}),
      await call(client, "add_to_cart", { dishId: "D0001" })
    ]) {
      const text = expectFailure(result, "CART_UNAVAILABLE");
      assert.doesNotMatch(text, /secret|database path|C:\\/i);
    }
  }, throwing);
});
