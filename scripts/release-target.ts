import { demoTarget } from "./demo-accounts.ts";

type Settings = Record<string, string | undefined>;

function validateUrl(value: string) {
  const url = new URL(value);
  const params = url.searchParams;
  const secure = ["require", "verify-full"].includes(params.get("sslmode") ?? "");
  if (!url.username || !url.password || !secure || url.hash ||
      (url.port && url.port !== "5432") ||
      !/^ep-[a-z0-9-]+\.[a-z0-9.-]+\.neon\.tech$/.test(url.hostname) ||
      [...params.keys()].some(key => !["sslmode", "channel_binding"].includes(key) || params.getAll(key).length !== 1) ||
      (params.has("channel_binding") && params.get("channel_binding") !== "require")) {
    throw new Error("Use the standard Neon connection strings.");
  }
  return url;
}

export function releaseTarget(development: Settings, release: Settings) {
  const dev = demoTarget(development.DIRECT_URL ?? "", development.DATABASE_URL ?? "");
  const direct = release.DIRECT_URL ?? "";
  const pooled = release.DATABASE_URL ?? "";
  const target = demoTarget(direct, pooled);
  if (target.split("/")[0] === dev.split("/")[0]) throw new Error("Development endpoint.");
  if (validateUrl(direct).username !== validateUrl(pooled).username) throw new Error("Role mismatch.");
  return { target, direct, pooled };
}

export function releaseStep(args: string[], target: string) {
  if (args.length === 0) return "preview";
  if (args.length === 1 && args[0] === "status") return "status";
  const [step, confirmation] = args;
  if (args.length === 2 && (step === "migrate" || step === "seed") &&
      confirmation === "--target=" + target) return step;
  throw new Error("Check the release step and target.");
}
