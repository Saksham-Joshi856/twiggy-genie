import "server-only";
import { createPrismaClient } from "./create-prisma-client.ts";

// Next.js can reload this module in development while the process stays alive.
const server = globalThis as typeof globalThis & {
  prisma?: ReturnType<typeof createPrismaClient>;
};

let prisma = server.prisma;

// Defer configuration until a validated request actually needs the database.
export function getPrisma() {
  prisma ??= createPrismaClient(process.env.DATABASE_URL);
  if (process.env.NODE_ENV !== "production") server.prisma = prisma;
  return prisma;
}
