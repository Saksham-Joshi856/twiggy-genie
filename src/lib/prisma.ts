import "server-only";
import { createPrismaClient } from "./create-prisma-client.ts";

// Next.js can reload this module in development while the process stays alive.
const server = globalThis as typeof globalThis & {
  prisma?: ReturnType<typeof createPrismaClient>;
};

export const prisma = server.prisma ?? createPrismaClient(process.env.DATABASE_URL);

if (process.env.NODE_ENV !== "production") server.prisma = prisma;
