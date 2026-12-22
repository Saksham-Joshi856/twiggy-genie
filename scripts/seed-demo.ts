import { config } from "dotenv";
import { hashPassword } from "../src/auth/credentials.ts";
import { destinations } from "../src/commerce/preferences.ts";
import { createPrismaClient } from "../src/lib/create-prisma-client.ts";
import { demos, demoTarget, missingDemos } from "./demo-accounts.ts";

config({ quiet: true });

let stage = "checking the direct and pooled Neon URLs";

async function seed() {
  const target = demoTarget(process.env.DIRECT_URL ?? "", process.env.DATABASE_URL ?? "");
  const args = process.argv.slice(2);
  if (args.length === 0) {
    console.log("Preview only. Confirm this endpoint and database in Neon:", target);
    console.log("To create missing demo accounts, run npm run db:seed:demo -- --target=" + target);
    return;
  }
  stage = "matching --target to the configured endpoint and database";
  if (args.length !== 1 || args[0] !== "--target=" + target) throw new Error();

  stage = "connecting to the demo database";
  const db = createPrismaClient(process.env.DIRECT_URL);
  try {
    const count = await db.$transaction(async tx => {
      const existing = await tx.user.findMany({
        where: { OR: [
          { email: { in: demos.map(d => d.email) } },
          { id: { in: demos.map(d => d.id) } }
        ] },
        select: { id: true, email: true, accountType: true }
      });
      stage = "checking for conflicting accounts";
      const missing = missingDemos(existing);
      stage = "creating the missing demo profiles";
      for (const { id, name, email, password, profile } of missing) {
        await tx.user.create({
          data: {
            id, name, email, accountType: "REGISTERED", passwordHash: await hashPassword(password),
            profile: { create: { ...profile, ...destinations[profile.city] } }
          },
          select: { id: true }
        });
      }
      return missing.length;
    }, { maxWait: 15000, timeout: 30000 });
    console.log("Demo accounts created:", count, "Already present:", demos.length - count);
  } finally {
    await db.$disconnect();
  }
}

// Never output a connection string, credential or a raw database error.
await seed().catch(() => {
  console.error("Demo seed failed while " + stage + ".");
  process.exitCode = 1;
});
