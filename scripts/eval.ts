import { parseArgs } from "node:util";
import path from "node:path";
import { runEvaluation } from "../src/evaluation/runner.ts";
import { writeEvaluationArtifacts } from "../src/evaluation/report.ts";
import { loadIntentsFromFile } from "../src/evaluation/dataset.ts";

function usage(): string {
  return [
    "Usage: npm run eval -- [options]",
    "",
    "Options:",
    "  --dry-run                Validate dataset and write artifacts without network or LLM requests.",
    "  --limit <n>              Evaluate only the first n selected intents.",
    "  --resume                 Reuse completed cases from artifacts/evaluation/checkpoint.json.",
    "  --force                  Ignore checkpoints and rerun all selected cases.",
    "  --base-url <url>         Base URL of the Twiggy Genie deployment.",
    "  --request-budget <n>     Maximum number of chat requests to make.",
    "  --dataset <path>         Path to intents.json.",
    "  --output-dir <path>      Directory for evaluation artifacts.",
    "  --run-id <id>            Write this run under artifacts/evaluation/<id>.",
    "  --ids <a,b,c>            Evaluate only the listed intent ids.",
    "  --fixed-25               Use the fixed 25-intent representative manifest.",
    "  --pacing-ms <n>          Delay between live cases. Default 2000.",
    "  --timeout-ms <n>         Per-request timeout. Default 60000.",
    "  --verbose                Print per-case progress."
  ].join("\n");
}

const { values } = parseArgs({
  options: {
    "dry-run": { type: "boolean", default: false },
    limit: { type: "string" },
    resume: { type: "boolean", default: false },
    force: { type: "boolean", default: false },
    "base-url": { type: "string" },
    "request-budget": { type: "string" },
    dataset: { type: "string" },
    "output-dir": { type: "string" },
    "run-id": { type: "string" },
    ids: { type: "string" },
    "pacing-ms": { type: "string" },
    "timeout-ms": { type: "string" },
    verbose: { type: "boolean", default: false },
    "fixed-25": { type: "boolean", default: false },
    help: { type: "boolean", default: false }
  },
  strict: true
});

if (values.help) {
  console.log(usage());
  process.exit(0);
}

const cwd = process.cwd();
const baseUrl = (values["base-url"] ?? process.env.BASE_URL ?? "https://twiggy-genie-ebon.vercel.app").replace(/\/$/, "");
const datasetPath = path.resolve(cwd, values.dataset ?? "data/raw/twiggy_genie_v1/intents.json");
const baseOutputDir = path.resolve(cwd, values["output-dir"] ?? "artifacts/evaluation");
const outputDir = values["run-id"] ? path.join(baseOutputDir, String(values["run-id"])) : baseOutputDir;
const limit = values.limit ? Number(values.limit) : null;
const requestBudget = values["request-budget"] ? Number(values["request-budget"]) : null;
const ids = values.ids ? values.ids.split(",").map((value) => Number(value.trim())).filter(Number.isInteger) : null;
const pacingMs = values["pacing-ms"] ? Number(values["pacing-ms"]) : 2000;
const timeoutMs = values["timeout-ms"] ? Number(values["timeout-ms"]) : 60000;

if (limit !== null && (!Number.isInteger(limit) || limit < 1)) {
  console.error("Invalid --limit value.");
  process.exit(1);
}
if (requestBudget !== null && (!Number.isInteger(requestBudget) || requestBudget < 1)) {
  console.error("Invalid --request-budget value.");
  process.exit(1);
}
if (ids && ids.some((id) => !Number.isInteger(id) || id < 1)) {
  console.error("Invalid --ids value.");
  process.exit(1);
}

const dataset = loadIntentsFromFile(datasetPath);
console.log("Loaded " + dataset.length + " intents; selected " + (limit ?? ids?.length ?? dataset.length) + ".");

const result = await runEvaluation({
  baseUrl,
  datasetPath,
  outputDir,
  dryRun: Boolean(values["dry-run"]),
  limit,
  resume: Boolean(values.resume),
  force: Boolean(values.force),
  ids,
  requestBudget,
  fixed25: Boolean(values["fixed-25"]),
  pacingMs,
  timeoutMs,
  verbose: Boolean(values.verbose)
});

await writeEvaluationArtifacts(outputDir, result.manifest, result.results, result.summary);

console.log("Wrote artifacts to " + outputDir);
console.log("Selected: " + result.summary.selectedIntents);
console.log("Executed: " + result.summary.executedIntents);
console.log("Passed: " + result.summary.passedIntents);
console.log("Failed: " + result.summary.failedIntents);
console.log("Blocked: " + result.summary.blockedIntents);
console.log("Not executed: " + result.summary.notExecutedIntents);
console.log("Task success rate: " + (result.summary.taskSuccessRate === null ? "n/a" : (result.summary.taskSuccessRate * 100).toFixed(1) + "%"));
if (values.verbose) {
  for (const item of result.results) {
    console.log(item.intentId + " " + item.finalStatus + " " + (item.failureReason ?? ""));
  }
}
