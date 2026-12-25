import "server-only";
import { getPrisma } from "./prisma.ts";
import { destinations, isCity, validDeliveryMinutes, type Preferences } from "../commerce/preferences.ts";
import type { AccountStore } from "../auth/store.ts";

const tokenFields = { id: true, label: true, createdAt: true, expiresAt: true } as const;

function activePersonal(userId: string) {
  return { userId, kind: "PERSONAL" as const, revokedAt: null, expiresAt: { gt: new Date() } };
}

export const publicFields = {
  id: true, name: true, accountType: true,
  profile: { select: {
    city: true, deliveryAddress: true, diet: true, allergens: true, budgetPaise: true, maxDeliveryMinutes: true
  } }
} as const;

export function identity(row: {
  id: string; name: string; accountType: "REGISTERED" | "EVALUATION";
  profile: (Omit<Preferences, "city" | "deliveryAddress"> & { city: string; deliveryAddress: string | null }) | null;
}) {
  const p = row.profile;
  if (!p || !isCity(p.city) || !p.deliveryAddress) throw new Error("Missing account preferences");
  if (row.accountType === "REGISTERED" && !validDeliveryMinutes(p.maxDeliveryMinutes)) {
    throw new Error("Missing delivery limit");
  }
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
  async finishLogin(id, verifiedHash, session, upgrade) {
    // One nested write. A concurrent password change must win over this login.
    try {
      await getPrisma().user.update({
        where: { id, accountType: "REGISTERED", passwordHash: verifiedHash },
        data: { ...(upgrade && { passwordHash: upgrade }), tokens: { create: session } },
        select: { id: true }
      });
      return true;
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "P2025") return false;
      throw error;
    }
  },
  async createPersonal(userId, session, label) {
    return getPrisma().accessToken.create({
      data: { userId, ...session, label }, select: tokenFields
    });
  },
  async listPersonal(userId) {
    return getPrisma().accessToken.findMany({
      where: activePersonal(userId), select: tokenFields, orderBy: { createdAt: "desc" }
    });
  },
  async revokePersonal(userId, id) {
    const result = await getPrisma().accessToken.updateMany({
      where: { ...activePersonal(userId), id }, data: { revokedAt: new Date() }
    });
    return result.count === 1;
  },
  async resolve(tokenHash, kind) {
    const accountTypes = kind === "EVALUATION"
      ? ["EVALUATION" as const]
      : ["REGISTERED" as const, "EVALUATION" as const];
    const match = await getPrisma().accessToken.findFirst({
      where: { tokenHash, kind, revokedAt: null, expiresAt: { gt: new Date() },
        user: { accountType: { in: accountTypes } } },
      select: { user: { select: publicFields } }
    });
    return match && identity(match.user);
  },
  async revokeWeb(tokenHash) {
    await getPrisma().accessToken.updateMany({
      where: { tokenHash, kind: "WEB", revokedAt: null }, data: { revokedAt: new Date() }
    });
  },
  async update(userId, profile) {
    await getPrisma().profile.update({ where: { userId }, data: stored(profile), select: { userId: true } });
  }
};
