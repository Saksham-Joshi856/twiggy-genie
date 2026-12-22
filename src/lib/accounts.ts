import "server-only";
import { getPrisma } from "./prisma.ts";
import { destinations, isCity, type Preferences } from "../commerce/preferences.ts";
import type { AccountStore } from "../auth/store.ts";

const publicFields = {
  id: true, name: true,
  profile: { select: {
    city: true, deliveryAddress: true, diet: true, allergens: true, budgetPaise: true
  } }
} as const;

function identity(row: {
  id: string; name: string;
  profile: (Omit<Preferences, "city" | "deliveryAddress"> & { city: string; deliveryAddress: string | null }) | null;
}) {
  const p = row.profile;
  if (!p || !isCity(p.city) || !p.deliveryAddress) throw new Error("Missing account preferences");
  return { id: row.id, name: row.name, profile: { ...p, city: p.city, deliveryAddress: p.deliveryAddress } };
}

function stored(p: Preferences) {
  return { ...p, ...destinations[p.city] };
}

export const accounts: AccountStore = {
  async register({ profile, ...user }, session) {
    try {
      await getPrisma().user.create({ data: {
        ...user, accountType: "REGISTERED", profile: { create: stored(profile) }, tokens: { create: session }
      }, select: { id: true } });
      return true;
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "P2002") return false;
      throw error;
    }
  },
  async evaluate(profile, session) {
    await getPrisma().user.create({ data: {
      name: "Evaluation", accountType: "EVALUATION",
      profile: { create: stored(profile) }, tokens: { create: session }
    }, select: { id: true } });
  },
  async login(email) {
    const row = await getPrisma().user.findUnique({
      where: { email, accountType: "REGISTERED" }, select: { ...publicFields, passwordHash: true }
    });
    return row && { ...identity(row), passwordHash: row.passwordHash };
  },
  async addSession(userId, session) {
    await getPrisma().accessToken.create({ data: { userId, ...session }, select: { id: true } });
  },
  async resolve(tokenHash, evaluation) {
    const match = await getPrisma().accessToken.findFirst({
      where: { tokenHash, revokedAt: null, expiresAt: { gt: new Date() },
        user: { accountType: evaluation ? "EVALUATION" : "REGISTERED" } },
      select: { user: { select: publicFields } }
    });
    return match && identity(match.user);
  },
  async revoke(tokenHash) {
    await getPrisma().accessToken.updateMany({
      where: { tokenHash, revokedAt: null }, data: { revokedAt: new Date() }
    });
  },
  async update(userId, profile) {
    await getPrisma().profile.update({ where: { userId }, data: stored(profile), select: { userId: true } });
  }
};
