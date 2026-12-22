import { demoIdentities } from "../src/auth/demo.ts";
import { defaultDeliveryMinutes, type Preferences } from "../src/commerce/preferences.ts";

// These public test logins are also published in README.md. Never use real passwords here.
export const demos = [
  {
    ...demoIdentities.aarav, name: "Aarav", password: "Demo-Masala-300",
    profile: { city: "Bengaluru", deliveryAddress: "Demo Gate A, Bengaluru",
      diet: "veg", allergens: ["peanut"], budgetPaise: 30000, maxDeliveryMinutes: defaultDeliveryMinutes }
  },
  {
    ...demoIdentities.meera, name: "Meera", password: "Demo-Millet-500",
    profile: { city: "Pune", deliveryAddress: "Demo Gate B, Pune",
      diet: "jain", allergens: ["dairy"], budgetPaise: 50000, maxDeliveryMinutes: defaultDeliveryMinutes }
  }
] satisfies { id: string; name: string; email: string; password: string; profile: Preferences }[];

export function demoTarget(directUrl: string, pooledUrl: string) {
  const direct = new URL(directUrl);
  const pooled = new URL(pooledUrl);
  const endpoint = direct.hostname.split(".")[0];
  if (!["postgres:", "postgresql:"].includes(direct.protocol) ||
      !["postgres:", "postgresql:"].includes(pooled.protocol) ||
      !endpoint.startsWith("ep-") || endpoint.endsWith("-pooler") ||
      !direct.hostname.endsWith(".neon.tech") ||
      pooled.hostname !== direct.hostname.replace(".", "-pooler.") ||
      direct.pathname !== pooled.pathname || !/^\/[\w-]+$/.test(direct.pathname)) {
    throw new Error("Check the direct and pooled Neon URLs.");
  }
  return endpoint + direct.pathname;
}

type Existing = { id: string; email: string | null; accountType: string };

// Never adopt a pre-existing registration, even if it used a public demo email.
export function missingDemos(existing: Existing[]) {
  return demos.filter(demo => {
    const hits = existing.filter(row => row.id === demo.id || row.email === demo.email);
    if (hits.length === 0) return true;
    const [row] = hits;
    if (hits.length !== 1 || row.id !== demo.id || row.email !== demo.email || row.accountType !== "REGISTERED") {
      throw new Error("Demo identity conflict.");
    }
    return false;
  });
}
