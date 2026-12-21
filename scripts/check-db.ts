import { config } from "dotenv";
import { createPrismaClient } from "../src/lib/create-prisma-client.ts";

config({ quiet: true });

async function check(connectionString: string | undefined, pooled: boolean) {
  if (!connectionString) return false;
  // Prevent two copies of the same endpoint from passing as two different checks.
  const endpoint = new URL(connectionString).hostname.split(".")[0];
  if (endpoint.endsWith("-pooler") !== pooled) return false;

  const client = createPrismaClient(connectionString);
  try {
    const rows = await client.$queryRaw<{ ok: number }[]>`SELECT 1 AS ok`;
    return rows.length === 1 && rows[0].ok === 1;
  } finally {
    await client.$disconnect();
  }
}

for (const [label, url] of [
  ["Pooled", process.env.DATABASE_URL],
  ["Direct", process.env.DIRECT_URL],
] as const) {
  // Driver exceptions may contain connection details. Report only the outcome.
  const passed = await check(url, label === "Pooled").catch(() => false);
  console.log(label + " connection: " + (passed ? "PASS" : "FAIL"));
  if (!passed) process.exitCode = 1;
}
