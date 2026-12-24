import { randomUUID } from "node:crypto";
import { type Diet } from "../commerce/food.ts";
import { stricterDiet, type City } from "../commerce/preferences.ts";

export const MAX_CONVERSATION_MESSAGES = 20;
export const MAX_HISTORY_MESSAGES = 12;
export const CONVERSATION_RETENTION_DAYS = 30;

export type AllergenTag =
  | "peanut"
  | "tree_nut"
  | "egg"
  | "dairy"
  | "shellfish"
  | "gluten"
  | "soy";

const ALLERGENS: readonly AllergenTag[] = [
  "peanut", "tree_nut", "egg", "dairy", "shellfish", "gluten", "soy"
];

export type BudgetMode = "under" | "upTo";

export type OrderingIntent = {
  diet?: Diet;
  excludedAllergens?: AllergenTag[];
  budgetPaise?: number;
  budgetMode?: BudgetMode;
  maxDeliveryMinutes?: number;
  cuisine?: string;
  dishName?: string;
  minSpice?: number;
  quantity?: number;
  selectedRestaurantId?: string;
  selectedDishId?: string;
};

export type SavedProfileSnapshot = {
  city: City;
  diet: Diet;
  allergens: AllergenTag[];
  budgetPaise: number;
  maxDeliveryMinutes: number | null;
};

export type LastSearchDish = {
  restaurantId: string;
  restaurantName?: string;
  dishId: string;
  dishName?: string;
  priceRupees?: string;
  etaMinutes?: number;
};

export type ConversationMessageRecord = {
  role: "user" | "assistant";
  content: string;
  createdAt: string;
};

export type ConversationRecord = {
  id: string;
  userId: string;
  version: number;
  intent: OrderingIntent;
  lastSearch: LastSearchDish[] | null;
  messages: ConversationMessageRecord[];
  createdAt: string;
  updatedAt: string;
};

export type ConversationStore = {
  get(userId: string, id: string): Promise<ConversationRecord | null>;
  create(userId: string, initial: { intent?: OrderingIntent; lastSearch?: LastSearchDish[] | null; messages?: ConversationMessageRecord[] }): Promise<ConversationRecord>;
  update(
    userId: string,
    id: string,
    expectedVersion: number,
    patch: {
      intent?: OrderingIntent;
      lastSearch?: LastSearchDish[] | null;
      appendMessages?: ConversationMessageRecord[];
      trimTo?: number;
    }
  ): Promise<ConversationRecord | null>;
};

function nowIso(): string {
  return new Date().toISOString();
}

function cloneIntent(intent: OrderingIntent): OrderingIntent {
  return {
    ...intent,
    excludedAllergens: intent.excludedAllergens ? [...intent.excludedAllergens] : undefined
  };
}

export function isAllergenTag(value: unknown): value is AllergenTag {
  return typeof value === "string" && (ALLERGENS as readonly string[]).includes(value);
}

export function validateIntentUpdate(
  value: unknown,
  saved: SavedProfileSnapshot
): { ok: true; intent: OrderingIntent } | { ok: false; reason: string } {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, reason: "Intent update must be an object." };
  }
  const input = value as Record<string, unknown>;
  const result: OrderingIntent = {};

  if (input.diet !== undefined) {
    if (input.diet === null) {
      // cleared; omit
    } else if (input.diet !== "jain" && input.diet !== "veg" && input.diet !== "eggetarian" && input.diet !== "nonveg") {
      return { ok: false, reason: "Invalid diet." };
    } else {
      result.diet = stricterDiet(saved.diet, input.diet as Diet);
    }
  }

  if (input.excludedAllergens !== undefined) {
    if (input.excludedAllergens === null) {
      // cleared
    } else if (!Array.isArray(input.excludedAllergens)) {
      return { ok: false, reason: "excludedAllergens must be an array." };
    } else {
      const tags: AllergenTag[] = [];
      for (const item of input.excludedAllergens) {
        if (!isAllergenTag(item)) return { ok: false, reason: "Unsupported allergen." };
        tags.push(item);
      }
      result.excludedAllergens = [...new Set([...saved.allergens, ...tags])];
    }
  }

  if (input.budgetPaise !== undefined) {
    if (input.budgetPaise === null) {
      // cleared
    } else if (typeof input.budgetPaise !== "number" || !Number.isSafeInteger(input.budgetPaise) || input.budgetPaise < 0) {
      return { ok: false, reason: "budgetPaise must be a non-negative integer." };
    } else if (input.budgetPaise > saved.budgetPaise) {
      result.budgetPaise = saved.budgetPaise;
    } else {
      result.budgetPaise = input.budgetPaise;
    }
  }

  if (input.budgetMode !== undefined) {
    if (input.budgetMode === null) {
      // cleared
    } else if (input.budgetMode !== "under" && input.budgetMode !== "upTo") {
      return { ok: false, reason: "budgetMode must be under or upTo." };
    } else {
      result.budgetMode = input.budgetMode as BudgetMode;
    }
  }

  if (input.maxDeliveryMinutes !== undefined) {
    if (input.maxDeliveryMinutes === null) {
      // cleared
    } else if (typeof input.maxDeliveryMinutes !== "number" || !Number.isInteger(input.maxDeliveryMinutes) || input.maxDeliveryMinutes < 0 || input.maxDeliveryMinutes > 1440) {
      return { ok: false, reason: "maxDeliveryMinutes must be an integer from 0 to 1440." };
    } else if (saved.maxDeliveryMinutes !== null && input.maxDeliveryMinutes > saved.maxDeliveryMinutes) {
      result.maxDeliveryMinutes = saved.maxDeliveryMinutes;
    } else {
      result.maxDeliveryMinutes = input.maxDeliveryMinutes;
    }
  }

  if (input.cuisine !== undefined) {
    if (input.cuisine === null) {
      // cleared
    } else if (typeof input.cuisine !== "string" || input.cuisine.trim().length === 0 || input.cuisine.length > 100) {
      return { ok: false, reason: "Invalid cuisine." };
    } else {
      result.cuisine = input.cuisine.trim();
    }
  }

  if (input.dishName !== undefined) {
    if (input.dishName === null) {
      // cleared
    } else if (typeof input.dishName !== "string" || input.dishName.trim().length === 0 || input.dishName.length > 100) {
      return { ok: false, reason: "Invalid dishName." };
    } else {
      result.dishName = input.dishName.trim();
    }
  }

  if (input.minSpice !== undefined) {
    if (input.minSpice === null) {
      // cleared
    } else if (typeof input.minSpice !== "number" || !Number.isInteger(input.minSpice) || input.minSpice < 0 || input.minSpice > 5) {
      return { ok: false, reason: "minSpice must be an integer from 0 to 5." };
    } else {
      result.minSpice = input.minSpice;
    }
  }

  if (input.quantity !== undefined) {
    if (input.quantity === null) {
      // cleared
    } else if (typeof input.quantity !== "number" || !Number.isInteger(input.quantity) || input.quantity < 1 || input.quantity > 100) {
      return { ok: false, reason: "quantity must be an integer from 1 to 100." };
    } else {
      result.quantity = input.quantity;
    }
  }

  if (input.selectedRestaurantId !== undefined) {
    if (input.selectedRestaurantId === null) {
      // cleared
    } else if (typeof input.selectedRestaurantId !== "string" || !/^R\d{3}$/.test(input.selectedRestaurantId)) {
      return { ok: false, reason: "Invalid restaurant ID." };
    } else {
      result.selectedRestaurantId = input.selectedRestaurantId;
    }
  }

  if (input.selectedDishId !== undefined) {
    if (input.selectedDishId === null) {
      // cleared
    } else if (typeof input.selectedDishId !== "string" || !/^D\d{4}$/.test(input.selectedDishId)) {
      return { ok: false, reason: "Invalid dish ID." };
    } else {
      result.selectedDishId = input.selectedDishId;
    }
  }

  // Remove cleared fields by checking original input nulls.
  for (const key of Object.keys(input)) {
    if (input[key] === null) {
      delete (result as Record<string, unknown>)[key];
    }
  }

  return { ok: true, intent: result };
}

export function mergeIntent(previous: OrderingIntent, update: OrderingIntent, saved: SavedProfileSnapshot): OrderingIntent {
  const next = cloneIntent(previous);
  for (const [key, value] of Object.entries(update)) {
    if (value === undefined) continue;
    if (value === null) {
      delete (next as Record<string, unknown>)[key];
      continue;
    }
    (next as Record<string, unknown>)[key] = Array.isArray(value) ? [...value] : value;
  }

  // Enforce saved profile restrictions (never weaken).
  if (next.diet) {
    next.diet = stricterDiet(saved.diet, next.diet);
  }
  if (next.excludedAllergens) {
    next.excludedAllergens = [...new Set([...saved.allergens, ...next.excludedAllergens])];
  } else {
    next.excludedAllergens = [...saved.allergens];
  }
  if (next.budgetPaise !== undefined && next.budgetPaise > saved.budgetPaise) {
    next.budgetPaise = saved.budgetPaise;
  }
  if (saved.maxDeliveryMinutes !== null && next.maxDeliveryMinutes !== undefined && next.maxDeliveryMinutes > saved.maxDeliveryMinutes) {
    next.maxDeliveryMinutes = saved.maxDeliveryMinutes;
  }
  if (next.minSpice !== undefined && (next.minSpice < 0 || next.minSpice > 5)) {
    delete next.minSpice;
  }

  // Drop fields that are now identical to saved defaults to keep temporary overrides minimal.
  if (next.diet === saved.diet) delete next.diet;
  if (next.budgetPaise === saved.budgetPaise && next.budgetMode === undefined) {
    // keep if mode explicitly differs? mode alone can be temporary
  }
  if (next.maxDeliveryMinutes === saved.maxDeliveryMinutes) delete next.maxDeliveryMinutes;
  if (next.excludedAllergens && next.excludedAllergens.length === saved.allergens.length &&
      next.excludedAllergens.every((a) => saved.allergens.includes(a))) {
    // keep temporary additional? If exactly saved, drop to avoid redundant
    const additional = next.excludedAllergens.filter((a) => !saved.allergens.includes(a));
    if (additional.length === 0) delete next.excludedAllergens;
  }

  return next;
}

export function effectiveConstraints(intent: OrderingIntent, saved: SavedProfileSnapshot): {
  diet: Diet;
  excludedAllergens: AllergenTag[];
  budgetPaise: number;
  budgetMode: BudgetMode;
  maxDeliveryMinutes: number | null;
  cuisine?: string;
  dishName?: string;
  minSpice?: number;
  quantity?: number;
  selectedRestaurantId?: string;
  selectedDishId?: string;
} {
  const diet = intent.diet ? stricterDiet(saved.diet, intent.diet) : saved.diet;
  const excludedAllergens = [...new Set([...saved.allergens, ...(intent.excludedAllergens ?? [])])];
  const budgetPaise = intent.budgetPaise !== undefined ? Math.min(saved.budgetPaise, intent.budgetPaise) : saved.budgetPaise;
  const budgetMode = intent.budgetMode ?? "upTo";
  let maxDeliveryMinutes: number | null = saved.maxDeliveryMinutes;
  if (intent.maxDeliveryMinutes !== undefined) {
    if (saved.maxDeliveryMinutes === null) {
      maxDeliveryMinutes = intent.maxDeliveryMinutes;
    } else {
      maxDeliveryMinutes = Math.min(saved.maxDeliveryMinutes, intent.maxDeliveryMinutes);
    }
  }
  return {
    diet,
    excludedAllergens,
    budgetPaise,
    budgetMode,
    maxDeliveryMinutes,
    cuisine: intent.cuisine,
    dishName: intent.dishName,
    minSpice: intent.minSpice,
    quantity: intent.quantity,
    selectedRestaurantId: intent.selectedRestaurantId,
    selectedDishId: intent.selectedDishId
  };
}

export function createMemoryConversationStore(): ConversationStore {
  const records = new Map<string, ConversationRecord>();

  function key(userId: string, id: string): string {
    return userId + ":" + id;
  }

  return {
    async get(userId, id) {
      const record = records.get(key(userId, id));
      if (!record || record.userId !== userId) return null;
      return {
        ...record,
        intent: cloneIntent(record.intent),
        lastSearch: record.lastSearch ? record.lastSearch.map((d) => ({ ...d })) : null,
        messages: record.messages.map((m) => ({ ...m }))
      };
    },
    async create(userId, initial) {
      const id = randomUUID();
      const timestamp = nowIso();
      const record: ConversationRecord = {
        id,
        userId,
        version: 1,
        intent: cloneIntent(initial.intent ?? {}),
        lastSearch: initial.lastSearch ? initial.lastSearch.map((d) => ({ ...d })) : null,
        messages: (initial.messages ?? []).map((m) => ({ ...m })),
        createdAt: timestamp,
        updatedAt: timestamp
      };
      records.set(key(userId, id), record);
      return {
        ...record,
        intent: cloneIntent(record.intent),
        lastSearch: record.lastSearch ? record.lastSearch.map((d) => ({ ...d })) : null,
        messages: record.messages.map((m) => ({ ...m }))
      };
    },
    async update(userId, id, expectedVersion, patch) {
      const record = records.get(key(userId, id));
      if (!record || record.userId !== userId || record.version !== expectedVersion) return null;

      if (patch.intent !== undefined) {
        record.intent = cloneIntent(patch.intent);
      }
      if (patch.lastSearch !== undefined) {
        record.lastSearch = patch.lastSearch ? patch.lastSearch.map((d) => ({ ...d })) : null;
      }
      if (patch.appendMessages && patch.appendMessages.length > 0) {
        record.messages = [...record.messages, ...patch.appendMessages.map((m) => ({ ...m }))];
      }
      const trimTo = patch.trimTo ?? MAX_CONVERSATION_MESSAGES;
      if (record.messages.length > trimTo) {
        record.messages = record.messages.slice(record.messages.length - trimTo);
      }
      record.version += 1;
      record.updatedAt = nowIso();
      records.set(key(userId, id), record);
      return {
        ...record,
        intent: cloneIntent(record.intent),
        lastSearch: record.lastSearch ? record.lastSearch.map((d) => ({ ...d })) : null,
        messages: record.messages.map((m) => ({ ...m }))
      };
    }
  };
}