import { config, parse } from "dotenv";
import { loadCatalogue } from "../src/commerce/catalogue.ts";
import { createPrismaClient } from "../src/lib/create-prisma-client.ts";
import { readFileSync } from "node:fs";
import { releaseTarget } from "./release-target.ts";
import { checkImport, verifyCatalogue } from "./catalogue-checks.ts";

config({ quiet: true });

const batchSize = 250;
function* batches<T>(rows: T[]) {
  for (let i = 0; i < rows.length; i += batchSize) {
    yield JSON.stringify(rows.slice(i, i + batchSize));
  }
}

let stage = "catalogue validation";
async function seed() {
  const catalogue = loadCatalogue();
  checkImport(catalogue);

  stage = "catalogue target checks";
  const production = process.env.NODE_ENV === "production";
  const args = process.argv.slice(2);
  if (production) {
    const release = releaseTarget(parse(readFileSync(".env")), parse(readFileSync(".env.release")));
    if (args.length !== 1 || args[0] !== "--production-target=" + release.target ||
        process.env.DIRECT_URL !== release.direct || process.env.DATABASE_URL !== release.pooled) throw new Error();
  } else if (args.length) throw new Error();
  const direct = new URL(process.env.DIRECT_URL ?? "");
  const pooled = new URL(process.env.DATABASE_URL ?? "");
  if (direct.hostname.split(".")[0].endsWith("-pooler") ||
      pooled.hostname !== direct.hostname.replace(".", "-pooler.") ||
      direct.pathname.length < 2 || direct.pathname !== pooled.pathname) {
    throw new Error();
  }

  const db = createPrismaClient(process.env.DIRECT_URL);
  try {
    stage = "catalogue transaction";
    const result = await db.$transaction(async tx => {
      let restaurants = 0;
      let dishes = 0;
      // Bind each batch as one parameter. PostgreSQL uses the table's own
      // column names and types to decode enums, arrays and numeric fields.
      for (const batch of batches([...catalogue.restaurants.values()])) {
        restaurants += await tx.$executeRaw`
          INSERT INTO "Restaurant" AS current_row
          SELECT * FROM jsonb_populate_recordset(NULL::"Restaurant", ${batch}::jsonb)
          ON CONFLICT ("id") DO UPDATE SET
            "name" = EXCLUDED."name", "city" = EXCLUDED."city",
            "cuisine" = EXCLUDED."cuisine", "lat" = EXCLUDED."lat",
            "lng" = EXCLUDED."lng", "rating" = EXCLUDED."rating",
            "hours" = EXCLUDED."hours", "open" = EXCLUDED."open",
            "priceBand" = EXCLUDED."priceBand"
          WHERE current_row.* IS DISTINCT FROM EXCLUDED.*
        `;
      }
      for (const batch of batches([...catalogue.dishes.values()])) {
        dishes += await tx.$executeRaw`
          INSERT INTO "Dish" AS current_row
          SELECT * FROM jsonb_populate_recordset(NULL::"Dish", ${batch}::jsonb)
          ON CONFLICT ("id") DO UPDATE SET
            "restaurantId" = EXCLUDED."restaurantId", "name" = EXCLUDED."name",
            "kind" = EXCLUDED."kind", "jainFriendly" = EXCLUDED."jainFriendly",
            "spiceLevel" = EXCLUDED."spiceLevel", "allergens" = EXCLUDED."allergens",
            "pricePaise" = EXCLUDED."pricePaise", "prepMinutes" = EXCLUDED."prepMinutes",
            "rating" = EXCLUDED."rating"
          WHERE current_row.* IS DISTINCT FROM EXCLUDED.*
        `;
      }
      if (production) {
        stage = "checking all imported fields before commit";
        verifyCatalogue(catalogue, await tx.restaurant.findMany(), await tx.dish.findMany());
      }
      return { restaurants, dishes };
    }, { maxWait: 15_000, timeout: 90_000 });
    console.log("Rows inserted or updated", result);
  } finally {
    await db.$disconnect();
  }
}

// Never log a driver error or the input records.
await seed().catch(() => {
  console.error("Seed failed during " + stage);
  process.exitCode = 1;
});
