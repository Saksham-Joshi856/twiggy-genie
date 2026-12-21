import { config } from "dotenv";
import { loadCatalogue } from "../src/commerce/catalogue.ts";
import { createPrismaClient } from "../src/lib/create-prisma-client.ts";
import { verifyCatalogue } from "./catalogue-checks.ts";

config({ quiet: true });

let stage = "loading the v1 catalogue";
async function verify() {
  const source = loadCatalogue();
  stage = "reading the database";
  const db = createPrismaClient(process.env.DIRECT_URL);
  try {
    // Read both tables from one consistent snapshot, even during a seed.
    const [restaurants, dishes] = await db.$transaction(async tx => {
      await tx.$executeRaw`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`;
      return [await tx.restaurant.findMany(), await tx.dish.findMany()] as const;
    }, { maxWait: 15_000, timeout: 30_000 });

    stage = "comparing database rows and v1 totals";
    const stats = verifyCatalogue(source, restaurants, dishes);
    console.log("All fields match the loader. 25 dishes per restaurant. No duplicate IDs.");
    console.log(stats);
  } finally {
    await db.$disconnect();
  }
}

await verify().catch(() => {
  console.error("Verification failed while " + stage);
  process.exitCode = 1;
});
