import { PrismaNeon } from "@prisma/adapter-neon";
import { PrismaClient } from "../generated/prisma/client.ts";

// Shared by the Next.js server and the standalone connectivity check.
export function createPrismaClient(connectionString: string | undefined) {
  if (!connectionString) throw new Error("Missing database configuration.");

  const adapter = new PrismaNeon({ connectionString, connectionTimeoutMillis: 15_000 });
  return new PrismaClient({ adapter, log: [] });
}
