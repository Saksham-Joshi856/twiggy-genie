import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { digest } from "../src/auth/credentials.ts";
import { emptyCart, planCart, type CartDish, type CartService, type Draft } from "../src/commerce/cart.ts";
import {
  approvalStep,
  checkoutTerms,
  expired,
  failure,
  previewLifetimeMs,
  recheck,
  stale,
  type CheckoutResult,
  type CheckoutService,
  type Receipt
} from "../src/commerce/checkout.ts";
import type { MenuItem, Restaurant } from "../src/commerce/catalogue.ts";
import { advance, type Status, type TrackedOrder, type TrackingService } from "../src/commerce/orders.ts";
import type { Preferences } from "../src/commerce/preferences.ts";
import {
  findMenu,
  findRestaurants,
  type RestaurantMenuOutcome,
  type RestaurantSearchFilters,
  type RestaurantSearchOptions,
  type RestaurantSearchOutcome
} from "../src/commerce/restaurants.ts";
import type { SearchCatalogue } from "../src/commerce/search.ts";
import { handleAccount } from "../src/auth/handlers.ts";
import type { AccountStore, Identity, Session, TokenInfo } from "../src/auth/store.ts";
import type { McpCatalogueServices, McpServices } from "../src/mcp/tools.ts";

type Shop = Omit<Restaurant, "hours" | "priceBand">;
type Item = Omit<MenuItem, "rating">;

const bengaluru = { lat: 12.9716, lng: 77.5946 };
const pune = { lat: 18.5204, lng: 73.8567 };

function shop(
  id: string, name: string, city: string, cuisine: string, rating: number,
  at: { lat: number; lng: number }, open = true
): Shop {
  return { id, name, city, cuisine, rating, lat: at.lat, lng: at.lng, open };
}

function dish(
  id: string, restaurantId: string, name: string, kind: Item["kind"],
  jainFriendly: boolean, allergens: string[] | null, spiceLevel: number,
  pricePaise: number, prepMinutes: number
): Item {
  return { id, restaurantId, name, kind, jainFriendly, allergens, spiceLevel, pricePaise, prepMinutes };
}

export const toolCatalogue: SearchCatalogue = {
  restaurants: new Map([
    ["R001", shop("R001", "Dosa Corner", "Bengaluru", "South Indian", 4.5, bengaluru)],
    ["R002", shop("R002", "Pasta Place", "Bengaluru", "Italian", 4.1, { lat: 12.9716, lng: 77.6 })],
    ["R003", shop("R003", "Closed Cafe", "Bengaluru", "Cafe", 4.8, bengaluru, false)],
    ["R004", shop("R004", "Pune Kitchen", "Pune", "Maharashtrian", 4.3, pune)],
    ["R005", shop("R005", "Cafe Two", "Bengaluru", "Cafe", 4.2, bengaluru)],
    ["R006", shop("R006", "Grill House", "Bengaluru", "North Indian", 4.4, bengaluru)]
  ]),
  dishes: new Map([
    ["D0001", dish("D0001", "R001", "Masala Dosa", "veg", false, [], 3, 27_200, 10)],
    ["D0002", dish("D0002", "R001", "Paneer Dosa", "veg", false, ["dairy"], 2, 32_000, 12)],
    ["D0003", dish("D0003", "R001", "Egg Dosa", "egg", false, ["egg"], 1, 20_000, 8)],
    ["D0004", dish("D0004", "R001", "Chicken Dosa", "meat", false, [], 4, 35_000, 14)],
    ["D0005", dish("D0005", "R001", "Jain Idli", "veg", true, [], 0, 15_000, 6)],
    ["D0006", dish("D0006", "R001", "Peanut Chutney Dosa", "veg", false, ["peanut"], 2, 25_000, 9)],
    ["D0007", dish("D0007", "R001", "Mystery Dosa", "veg", false, null, 1, 18_000, 7)],
    ["D0008", dish("D0008", "R002", "Veg Pasta", "veg", false, ["gluten"], 1, 30_000, 15)],
    ["D0009", dish("D0009", "R002", "Cheese Pasta", "veg", false, ["gluten", "dairy"], 1, 34_000, 15)],
    ["D0010", dish("D0010", "R003", "Closed Special", "veg", false, [], 0, 10_000, 5)],
    ["D0011", dish("D0011", "R004", "Pune Thali", "veg", true, [], 2, 22_000, 10)],
    ["D0012", dish("D0012", "R004", "Dairy Thali", "veg", true, ["dairy"], 1, 24_000, 10)],
    ["D0013", dish("D0013", "R001", "Deluxe Thali", "veg", false, [], 2, 30_001, 11)],
    ["D0015", dish("D0015", "R001", "Slow Dosa", "veg", false, [], 1, 20_000, 13)],
    ["D0016", dish("D0016", "R001", "Rava Dosa", "veg", false, [], 2, 21_000, 8)],
    ["D0017", dish("D0017", "R001", "Onion Dosa", "veg", false, [], 1, 19_000, 7)],
    ["D0018", dish("D0018", "R001", "Ghee Roast", "veg", false, ["dairy"], 1, 24_000, 9)],
    ["D0019", dish("D0019", "R001", "Set Dosa", "veg", false, [], 1, 23_000, 8)],
    ["D0020", dish("D0020", "R001", "Paper Dosa", "veg", false, [], 1, 20_000, 7)],
    ["D0021", dish("D0021", "R005", "Cafe Sandwich", "veg", false, [], 1, 16_000, 9)],
    ["D0022", dish("D0022", "R005", "Cold Coffee", "veg", false, ["dairy"], 0, 12_000, 4)],
    ["D0023", dish("D0023", "R006", "Grill Chicken", "meat", false, [], 4, 40_000, 8)]
  ])
};

/** Uses the real pure commerce services over an offline catalogue. */
export function catalogueServices(
  catalogue: SearchCatalogue = toolCatalogue,
  cart?: CartService
): McpServices {
  return {
    async searchRestaurants(
      profile: Preferences,
      filters?: RestaurantSearchFilters,
      options?: RestaurantSearchOptions
    ): Promise<RestaurantSearchOutcome> {
      return findRestaurants(catalogue, profile, filters, options);
    },
    async getMenu(profile: Preferences, restaurantId: unknown): Promise<RestaurantMenuOutcome> {
      return findMenu(catalogue, profile, restaurantId);
    },
    // Protocol and auth tests never call cart, checkout or order tools. Cart,
    // checkout and order tests inject real in-memory services through servicesFor.
    cart: cart ?? (async () => { throw new Error("Cart service is not configured for this test"); }),
    checkout: async () => { throw new Error("Checkout service is not configured for this test"); },
    tracking: async () => { throw new Error("Tracking service is not configured for this test"); }
  };
}

export type MemoryOrder = {
  id: string;
  userId: string;
  previewId: string;
  restaurantId: string;
  totalPaise: number;
  etaMinutes: number;
  placedAt: string;
  status: Status;
  simulationSpeed: number;
  acceptedAt: Date | null;
  preparingAt: Date | null;
  outForDeliveryAt: Date | null;
  deliveredAt: Date | null;
  cancelledAt: Date | null;
  deliveryCity: string;
  deliveryAddress: string;
  items: { dishId: string; dishName: string; unitPricePaise: number; quantity: number }[];
};

type MemoryPreview = {
  id: string;
  userId: string;
  tokenHash: string;
  cartId: string;
  snapshot: unknown;
  cartVersion: number;
  createdAt: Date;
  expiresAt: Date;
  consumedAt: Date | null;
  confirmationsNeeded: number;
  confirmationsCompleted: number;
  secondApprovalId: string | null;
  idempotencyKeyHash: string | null;
  totalPaise: number;
  deliveryCity: string;
  deliveryAddress: string;
};

type MemoryState = {
  drafts: Map<string, Draft>;
  previews: MemoryPreview[];
  orders: MemoryOrder[];
  clock: { now: Date };
};

type MemoryContext = MemoryState & {
  users: Map<string, Identity & { email?: string; passwordHash?: string }>;
  cart: CartService;
  checkout: CheckoutService;
  tracking: TrackingService;
};

const storeContexts = new WeakMap<AccountStore, MemoryContext>();

function contextFor(store: AccountStore): MemoryContext {
  const context = storeContexts.get(store);
  if (!context) throw new Error("Unknown memory store");
  return context;
}

// The in-memory cart runs the real planCart/cartView rules and stores one draft
// per authenticated user ID, like the Prisma-backed runCart service. Mutable
// catalogue fields are read live so tests can simulate price or closure changes.
function createMemoryCart(
  profiles: { get(userId: string): { profile: Preferences } | undefined },
  drafts: Map<string, Draft>,
  catalogue = toolCatalogue
): CartService {
  const dishes = new Map<string, CartDish>();
  for (const item of catalogue.dishes.values()) {
    const restaurant = catalogue.restaurants.get(item.restaurantId);
    if (!restaurant) continue;
    dishes.set(item.id, {
      id: item.id,
      restaurantId: item.restaurantId,
      get name() { return item.name; },
      get kind() { return item.kind; },
      get jainFriendly() { return item.jainFriendly; },
      get allergens() { return item.allergens; },
      get pricePaise() { return item.pricePaise; },
      get prepMinutes() { return item.prepMinutes; },
      restaurant: {
        id: restaurant.id,
        name: restaurant.name,
        city: restaurant.city,
        lat: restaurant.lat,
        lng: restaurant.lng,
        get open() { return restaurant.open; }
      }
    });
  }
  return async (userId, action, expectedVersion) => {
    const profile = profiles.get(userId)?.profile;
    if (!profile) throw new Error("Missing account preferences");
    const current = drafts.get(userId) ?? emptyCart();
    const candidate = action.type === "add" ? dishes.get(action.dishId) : undefined;
    const { cart, error, next } = planCart(profile, current, action, candidate, expectedVersion);
    if (next) drafts.set(userId, next);
    return { cart, error };
  };
}

function receiptOf(order: MemoryOrder): Receipt {
  return {
    id: order.id,
    status: order.status,
    totalPaise: order.totalPaise,
    etaMinutes: order.etaMinutes,
    placedAt: order.placedAt,
    deliveryAddress: order.deliveryAddress,
    deliveryCity: order.deliveryCity
  };
}

// Runs the real pure checkout rules over in-memory preview and order state. The
// service body has no awaits, so each operation is atomic in the single thread,
// matching the owner-locked Prisma transaction for these tests.
function createMemoryCheckout(
  state: MemoryState,
  profiles: { get(userId: string): { profile: Preferences } | undefined }
): CheckoutService {
  const { drafts, previews, orders, clock } = state;
  return async (userId, action): Promise<CheckoutResult> => {
    if (action.type === "preview") {
      const current = drafts.get(userId) ?? emptyCart();
      if (action.cartVersion !== undefined && current.version !== action.cartVersion) return stale();
      const profile = profiles.get(userId)?.profile;
      if (!profile) throw new Error("Missing account preferences");
      const terms = checkoutTerms(profile, current);
      if (terms.state === "rejected") return terms;
      const confirmationsNeeded = terms.summary.confirmationsNeeded;
      if (confirmationsNeeded !== 1 && confirmationsNeeded !== 2) throw new Error("Invalid confirmation count");
      const confirmationId = "ord_" + randomBytes(32).toString("base64url");
      const createdAt = new Date(clock.now);
      const expiresAt = new Date(createdAt.getTime() + previewLifetimeMs);
      const { summary, snapshot } = structuredClone({ summary: terms.summary, snapshot: terms.snapshot });
      previews.push({
        id: randomUUID(),
        userId,
        tokenHash: digest(confirmationId),
        cartId: userId,
        snapshot,
        cartVersion: current.version,
        createdAt,
        expiresAt,
        consumedAt: null,
        confirmationsNeeded,
        confirmationsCompleted: 0,
        secondApprovalId: null,
        idempotencyKeyHash: null,
        totalPaise: summary.totalPaise,
        deliveryCity: summary.deliveryCity,
        deliveryAddress: summary.deliveryAddress
      });
      return { state: "preview", preview: { ...summary, confirmationId, expiresAt: expiresAt.toISOString() } };
    }

    const { confirmationId, approved, idempotencyKey, secondApprovalId } = action;
    if (approved !== true || !confirmationId || !idempotencyKey) {
      return failure("APPROVAL_REQUIRED", "Review the order and explicitly confirm it.");
    }
    const tokenHash = digest(confirmationId);
    const saved = previews.find(p => p.tokenHash === tokenHash && p.userId === userId);
    if (!saved) return failure("INVALID_CONFIRMATION", "Request a new preview for this account.");
    const keyHash = digest(idempotencyKey);
    const now = new Date(clock.now);
    const step = approvalStep(saved, keyHash, secondApprovalId, now);
    if (step.state === "rejected") return step;
    if (step.state === "replay") {
      const order = orders.find(o => o.previewId === saved.id && o.userId === userId);
      if (!order) throw new Error("Missing order for consumed preview");
      return { state: "placed", replayed: true, order: receiptOf(order) };
    }
    if (!saved.idempotencyKeyHash &&
        previews.some(p => p.userId === userId && p.idempotencyKeyHash === keyHash)) {
      return failure("KEY_CONFLICT", "Use a new checkout key for a new preview.");
    }
    const current = drafts.get(userId) ?? emptyCart();
    const profile = profiles.get(userId)?.profile;
    if (!profile) throw new Error("Missing account preferences");
    const terms = recheck(saved, profile, current);
    if (terms.state === "rejected") return terms;
    const { summary } = terms;
    if (summary.totalPaise !== saved.totalPaise || summary.deliveryAddress !== saved.deliveryAddress ||
        summary.deliveryCity !== saved.deliveryCity) return stale();
    if (step.state === "ask") {
      const secondId = saved.secondApprovalId ?? randomUUID();
      saved.confirmationsCompleted = 1;
      saved.idempotencyKeyHash = keyHash;
      saved.secondApprovalId = secondId;
      return { state: "confirm_again", secondApprovalId: secondId };
    }
    if (now >= saved.expiresAt) return expired();
    if (!summary.restaurant) throw new Error("Missing order restaurant");
    saved.consumedAt = now;
    saved.confirmationsCompleted = saved.confirmationsNeeded;
    saved.idempotencyKeyHash = keyHash;
    const lines = summary.items.map(item => ({
      dishId: item.dishId,
      dishName: item.name,
      unitPricePaise: item.unitPaise,
      quantity: item.quantity
    }));
    if (!lines.length ||
        lines.reduce((sum, line) => sum + line.unitPricePaise * line.quantity, 0) !== saved.totalPaise) {
      throw new Error("Invalid order lines");
    }
    const order: MemoryOrder = {
      id: randomUUID(),
      userId,
      previewId: saved.id,
      restaurantId: summary.restaurant.id,
      totalPaise: summary.totalPaise,
      etaMinutes: summary.etaMinutes,
      placedAt: now.toISOString(),
      status: "PLACED",
      simulationSpeed: 1,
      acceptedAt: null,
      preparingAt: null,
      outForDeliveryAt: null,
      deliveredAt: null,
      cancelledAt: null,
      deliveryCity: summary.deliveryCity,
      deliveryAddress: summary.deliveryAddress,
      items: lines
    };
    orders.push(order);
    drafts.set(userId, emptyCart(current.version + 1));
    return { state: "placed", replayed: false, order: receiptOf(order) };
  };
}

// Runs the real pure simulator over the shared in-memory orders and controlled
// clock. Each call is synchronous, so it is atomic in the single thread like
// the owner-filtered row-locked Prisma transaction.
function createMemoryTracking(state: MemoryState, catalogue = toolCatalogue): TrackingService {
  const { orders, clock } = state;
  const pageSize = 10;

  function view(order: MemoryOrder, cancel: boolean): TrackedOrder {
    const result = advance({
      placedAt: new Date(order.placedAt),
      etaMinutes: order.etaMinutes,
      simulationSpeed: order.simulationSpeed,
      status: order.status,
      acceptedAt: order.acceptedAt,
      preparingAt: order.preparingAt,
      outForDeliveryAt: order.outForDeliveryAt,
      deliveredAt: order.deliveredAt,
      cancelledAt: order.cancelledAt
    }, new Date(clock.now), cancel);
    if (result.change) Object.assign(order, result.change);
    const restaurant = catalogue.restaurants.get(order.restaurantId);
    return {
      ...result.view,
      id: order.id,
      restaurantId: order.restaurantId,
      restaurant: restaurant?.name ?? "",
      totalPaise: order.totalPaise,
      deliveryCity: order.deliveryCity,
      placedAt: order.placedAt,
      etaMinutes: order.etaMinutes,
      simulationSpeed: order.simulationSpeed,
      items: order.items.map(item => ({ ...item }))
    };
  }

  return async (owner, action) => {
    if (action.type === "history") {
      const owned = orders
        .filter(order => order.userId === owner)
        .sort((a, b) => b.placedAt.localeCompare(a.placedAt) || b.id.localeCompare(a.id));
      let start = 0;
      if (action.before !== undefined) {
        const index = owned.findIndex(order => order.id === action.before);
        if (index < 0) return null;
        start = index + 1;
      }
      const page = owned.slice(start, start + pageSize);
      const next = start + pageSize < owned.length ? page[pageSize - 1].id : null;
      return { orders: page.map(order => view(order, false)), next };
    }
    const order = orders.find(item => item.id === action.id && item.userId === owner);
    if (!order) return null;
    return { order: view(order, action.type === "cancel") };
  };
}

export function cartForStore(store: AccountStore): CartService {
  return contextFor(store).cart;
}

export function checkoutForStore(store: AccountStore): CheckoutService {
  return contextFor(store).checkout;
}

export function trackingForStore(store: AccountStore): TrackingService {
  return contextFor(store).tracking;
}

export function clockForStore(store: AccountStore): { now: Date } {
  return contextFor(store).clock;
}

export function ordersForStore(store: AccountStore): readonly MemoryOrder[] {
  return contextFor(store).orders;
}

export function servicesFor(
  store: AccountStore,
  catalogue: McpCatalogueServices = catalogueServices()
): McpServices {
  const context = contextFor(store);
  return { ...catalogue, cart: context.cart, checkout: context.checkout, tracking: context.tracking };
}

export function createMemoryStore(catalogue: SearchCatalogue = toolCatalogue) {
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

  const state: MemoryState = {
    drafts: new Map(),
    previews: [],
    orders: [],
    clock: { now: new Date("2026-12-23T12:00:00.000Z") }
  };
  const cart = createMemoryCart(users, state.drafts, catalogue);
  const checkout = createMemoryCheckout(state, users);
  const tracking = createMemoryTracking(state, catalogue);
  storeContexts.set(store, { ...state, users, cart, checkout, tracking });
  return { store, users, sessions, clock: state.clock };
}

export const testOrigin = "https://example.test";

function jsonPost(path: string, body: object, headers: Record<string, string> = {}) {
  return new Request(testOrigin + path, {
    method: "POST",
    headers: { origin: testOrigin, "content-type": "application/json", ...headers },
    body: JSON.stringify(body)
  });
}

export async function issueEvalToken(
  store: AccountStore,
  profile: { city: string; diet: string; allergens: string[]; budget: number } = {
    city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 300
  }
) {
  const res = await handleAccount(jsonPost("/api/eval/token", profile), "eval", store);
  assert.equal(res.status, 200);
  const { token } = await res.json();
  return token as string;
}

export async function signupPersonalToken(
  store: AccountStore,
  email: string,
  profile: { city: string; diet: string; allergens: string[]; budget: number }
) {
  const signup = await handleAccount(
    jsonPost("/api/auth/signup", {
      name: "User " + profile.city,
      email,
      password: "offline test passphrase",
      city: profile.city,
      deliveryAddress: profile.city + " Gate 1",
      diet: profile.diet,
      allergens: profile.allergens,
      budget: profile.budget
    }),
    "signup",
    store
  );
  assert.equal(signup.status, 200);
  const cookie = signup.headers.get("set-cookie")!.split(";")[0];
  const { user } = await signup.json();
  const tokenRes = await handleAccount(
    jsonPost("/api/auth/tokens", { label: "MCP Client" }, { cookie, "x-twiggy-view": user.viewKey }),
    "createToken",
    store
  );
  assert.equal(tokenRes.status, 201);
  const created = await tokenRes.json();
  return { pat: created.token as string, patInfo: created.info as TokenInfo, cookie };
}
