// Local operator command. Never called by install, build or the app.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "dotenv";
import { releaseStep, releaseTarget } from "./release-target.ts";

let stage = "reading .env and .env.release";
function main() {
  const development = parse(readFileSync(".env"));
  const release = parse(readFileSync(".env.release"));
  stage = "checking separate development and release endpoints, roles and TLS options";
  const { target, direct, pooled } = releaseTarget(development, release);
  console.log("Release endpoint/database:", target);
  stage = "checking the selected operation and exact --target";
  const step = releaseStep(process.argv.slice(2), target);
  if (step === "preview") {
    console.log("Preview only. Compare with the production branch in Neon before continuing.");
    return;
  }

  // Environment overrides apply only to child processes. Do not pass URLs in argv.
  const env: NodeJS.ProcessEnv = { ...process.env, NODE_ENV: "production", DIRECT_URL: direct, DATABASE_URL: pooled };
  const prisma = join("node_modules", "prisma", "build", "index.js");
  function run(label: string, ...args: string[]) {
    stage = label;
    const result = spawnSync(process.execPath, args, { env, stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" });
    // Suppress raw driver and CLI diagnostics, which may include credentials.
    if (result.status !== 0) throw new Error();
    console.log(label + " passed");
  }

  run("Database connections", "scripts/check-db.ts");
  if (step === "migrate") {
    run("Migration deployment", prisma, "migrate", "deploy");
  }
  if (step === "status") {
    stage = "migration status";
    const result = spawnSync(process.execPath, [prisma, "migrate", "status"], { env, encoding: "utf8" });
    // Match only project migration names, never print a URL from Prisma.
    const pending = result.stdout?.match(/^\d{14}_[a-z0-9_]+\s*$/gm);
    if (pending?.length) console.log("Review migration names:", pending.map(s => s.trim()).join(", "));
    if (result.status !== 0) {
      console.error("Schema is pending, divergent or unavailable. Review before migrating.");
      process.exitCode = 1;
    } else console.log("Schema up to date.");
    return;
  }
  run("Migration status", prisma, "migrate", "status");
  if (step === "seed") {
    run("Catalogue import", "scripts/seed-catalogue.ts", "--production-target=" + target);
    run("Catalogue verification", "scripts/verify-catalogue.ts");
    run("Demo accounts", "scripts/seed-demo.ts", "--target=" + target);
  }
}

try {
  main();
} catch {
  console.error("Release stopped during " + stage + ".");
  process.exitCode = 1;
}
