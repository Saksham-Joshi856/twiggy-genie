import { allergenLabels, dietLabels, type Preferences } from "../commerce/preferences.ts";

export const INR = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });

export function money(paise: number): string {
  return INR.format(paise / 100);
}

/** Formats an authoritative rupee string without changing its value. */
export function rupees(value: string | number): string {
  if (typeof value === "number") return money(value);
  return "₹" + value;
}

const tokenPatterns: RegExp[] = [
  /\b(?:pat|eval|web|apr|ord)_[\w-]{8,}\b/g,
  /\bsk-or-[A-Za-z0-9_-]{6,}\b/g,
  /\bBearer\s+\S+/gi,
  /\b(?:confirmationId|secondApprovalId|idempotencyKey|approvalReference)\b\s*[:=]\s*[^\s,;]+/gi
];

/** Plain-text display gate. Never render approval references or credentials. */
export function redactForDisplay(text: string): string {
  let out = text;
  for (const pattern of tokenPatterns) out = out.replace(pattern, "[redacted]");
  return out;
}

const sensitiveKey = /(?:confirm|token|authorization|password|secret|address|idempotency|approval)/i;
const safeArgKeys = new Set([
  "city", "cuisine", "dishName", "minRating", "minSpice", "maxMinutes", "quantity", "vegOnly",
  "diet", "allergens", "budgetRupees", "budgetMode", "limit", "offset", "dishesPerRestaurant",
  "restaurantId", "dishId", "cartVersion", "orderId"
]);

export type DisplayArg = { key: string; value: string };

/**
 * Converts real tool arguments into bounded, display-safe key/value pairs.
 * Only known MCP arguments are shown; anything sensitive is dropped.
 */
export function safeToolArgs(tool: string, args: Record<string, unknown>): DisplayArg[] {
  void tool;
  const out: DisplayArg[] = [];
  for (const [key, value] of Object.entries(args ?? {})) {
    if (!safeArgKeys.has(key) || sensitiveKey.test(key)) continue;
    let shown: string;
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      shown = String(value);
    } else if (Array.isArray(value) && value.every((item) =>
      typeof item === "string" || typeof item === "number" || typeof item === "boolean")) {
      shown = value.join(", ");
    } else {
      continue;
    }
    shown = redactForDisplay(shown).slice(0, 120);
    out.push({ key, value: shown });
  }
  return out.slice(0, 12);
}

export const toolTitles: Record<string, string> = {
  search_restaurants: "Search restaurants",
  get_menu: "Read menu",
  view_cart: "Check cart",
  add_to_cart: "Add to cart",
  preview_order: "Prepare order preview",
  track_order: "Track order"
};

export function toolTitle(tool: string): string {
  return toolTitles[tool] ?? tool.replace(/_/g, " ").slice(0, 40);
}

export const statusLabels: Record<string, string> = {
  PLACED: "Order placed",
  ACCEPTED: "Accepted",
  PREPARING: "Preparing",
  OUT_FOR_DELIVERY: "Out for delivery",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled"
};

export function statusLabel(status: string): string {
  return statusLabels[status] ?? status.replace(/_/g, " ").toLowerCase();
}

export const stageLabels: Record<string, string> = {
  awaiting_approval: "Waiting for your approval",
  awaiting_second_approval: "Waiting for your second approval",
  placed: "Order placed",
  cancellation_requested: "Waiting for cancellation approval",
  cancelled: "Order cancelled",
  expired: "Preview expired",
  stale: "Preview no longer valid",
  failed: "Approval not completed"
};

export function stageLabel(stage: string): string {
  return stageLabels[stage] ?? stage.replace(/_/g, " ");
}

export function kindLabel(kind: string): string {
  if (kind === "veg") return "Vegetarian";
  if (kind === "egg") return "Contains egg";
  if (kind === "meat") return "Non-vegetarian";
  return "Diet not declared";
}

export function allergenText(tags: readonly string[]): string {
  if (!tags.length) return "None declared";
  return tags.map((tag) => (allergenLabels as Record<string, string>)[tag] ?? tag).join(", ");
}

export function dietLabel(diet: string): string {
  return (dietLabels as Record<string, string>)[diet] ?? diet;
}

export type EffectiveConstraints = {
  diet?: string;
  excludedAllergens?: string[];
  budgetPaise?: number;
  budgetMode?: string;
  maxDeliveryMinutes?: number | null;
  cuisine?: string;
  dishName?: string;
  minSpice?: number;
  quantity?: number;
};

export function normalizeConstraints(value: unknown): EffectiveConstraints | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const out: EffectiveConstraints = {};
  if (typeof record.diet === "string") out.diet = record.diet;
  if (Array.isArray(record.excludedAllergens)) {
    out.excludedAllergens = record.excludedAllergens.filter((tag): tag is string => typeof tag === "string");
  }
  if (typeof record.budgetPaise === "number" && Number.isFinite(record.budgetPaise)) out.budgetPaise = record.budgetPaise;
  if (record.budgetMode === "under" || record.budgetMode === "upTo") out.budgetMode = record.budgetMode;
  if (record.maxDeliveryMinutes === null || (typeof record.maxDeliveryMinutes === "number" && Number.isFinite(record.maxDeliveryMinutes))) {
    out.maxDeliveryMinutes = record.maxDeliveryMinutes as number | null;
  }
  if (typeof record.cuisine === "string") out.cuisine = record.cuisine;
  if (typeof record.dishName === "string") out.dishName = record.dishName;
  if (typeof record.minSpice === "number" && Number.isFinite(record.minSpice)) out.minSpice = record.minSpice;
  if (typeof record.quantity === "number" && Number.isFinite(record.quantity)) out.quantity = record.quantity;
  return out;
}

export type ConstraintChip = { key: string; label: string; source: "Saved profile" | "This chat" };

/** Shows real effective constraints and whether each value comes from the saved profile or chat. */
export function constraintChips(constraints: EffectiveConstraints, saved?: Partial<Preferences> | null): ConstraintChip[] {
  const chips: ConstraintChip[] = [];
  if (constraints.diet) {
    const same = !!saved && saved.diet === constraints.diet;
    chips.push({
      key: "diet",
      label: "Diet: " + dietLabel(constraints.diet) + (same ? "" : " (narrowed)"),
      source: same ? "Saved profile" : "This chat"
    });
  }
  const excluded = constraints.excludedAllergens ?? [];
  if (excluded.length > 0) {
    const savedTags = saved?.allergens ?? [];
    chips.push({
      key: "allergens",
      label: "Exclude declared allergens: " + excluded.map((tag) => (allergenLabels as Record<string, string>)[tag] ?? tag).join(", "),
      source: excluded.every((tag) => savedTags.includes(tag as never)) ? "Saved profile" : "This chat"
    });
  } else {
    chips.push({ key: "allergens", label: "No excluded allergen tags", source: "Saved profile" });
  }
  if (constraints.budgetPaise !== undefined) {
    const mode = constraints.budgetMode === "under" ? "under" : "up to";
    const sameBudget = !!saved && saved.budgetPaise === constraints.budgetPaise && constraints.budgetMode === "upTo";
    chips.push({
      key: "budget",
      label: "Budget: " + mode + " " + rupees((constraints.budgetPaise / 100).toFixed(2)),
      source: sameBudget ? "Saved profile" : "This chat"
    });
  } else if (constraints.budgetMode) {
    chips.push({
      key: "budgetMode",
      label: "Budget rule: " + (constraints.budgetMode === "under" ? "strictly under (excludes exact amount)" : "up to (includes exact amount)"),
      source: "This chat"
    });
  }
  const savedMinutes = saved?.maxDeliveryMinutes ?? null;
  if (constraints.maxDeliveryMinutes !== undefined && constraints.maxDeliveryMinutes !== null) {
    const sameMinutes = !!saved && savedMinutes === constraints.maxDeliveryMinutes;
    chips.push({
      key: "eta",
      label: "Max delivery: " + constraints.maxDeliveryMinutes + " min",
      source: sameMinutes ? "Saved profile" : "This chat"
    });
  } else if (constraints.maxDeliveryMinutes === null) {
    chips.push({ key: "eta", label: "Max delivery: profile default", source: "Saved profile" });
  }
  if (constraints.cuisine) chips.push({ key: "cuisine", label: "Cuisine: " + constraints.cuisine, source: "This chat" });
  if (constraints.dishName) chips.push({ key: "dishName", label: "Dish: " + constraints.dishName, source: "This chat" });
  if (constraints.minSpice !== undefined) {
    chips.push({ key: "spice", label: "Minimum spice: " + constraints.minSpice + "/5", source: "This chat" });
  }
  if (constraints.quantity !== undefined) {
    chips.push({ key: "quantity", label: "Quantity: " + constraints.quantity, source: "This chat" });
  }
  return chips;
}

export function formatIstTime(value: string): string {
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return value;
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true
  }).format(ms) + " IST";
}

export function formatIstDateTime(value: string): string {
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return value;
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true
  }).format(ms) + " IST";
}

export type PreviewFact = { label: string; value: string };

/** Display facts for a real preview. The opaque approval reference is never a display fact. */
export function previewFacts(preview: {
  etaMinutes: number;
  confirmationsNeeded: 1 | 2;
  expiresAt: string;
  approvalStage: string | null;
  readyForApproval: boolean;
  problem: { code: string; reason: string } | null;
  approvalReference: string | null;
}): PreviewFact[] {
  const facts: PreviewFact[] = [
    { label: "Estimated delivery", value: preview.etaMinutes + " min" },
    { label: "Approvals needed", value: preview.confirmationsNeeded === 2 ? "2 (separate confirmations)" : "1" },
    { label: "Preview valid until", value: formatIstDateTime(preview.expiresAt) }
  ];
  if (preview.approvalStage) facts.push({ label: "Stage", value: stageLabel(preview.approvalStage) });
  return facts;
}
