import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { CaseResult, EvaluationManifest, EvaluationSummary } from "./types.ts";
import { redactText, redactValue } from "./redaction.ts";

export async function writeEvaluationArtifacts(
  outputDir: string,
  manifest: EvaluationManifest,
  results: CaseResult[],
  summary: EvaluationSummary
): Promise<void> {
  await mkdir(outputDir, { recursive: true });
  await writeFile(
    path.join(outputDir, "manifest.json"),
    JSON.stringify(redactValue(manifest), null, 2) + "\n",
    "utf8"
  );
  const lines = results.map((result) => JSON.stringify(redactValue(result)));
  await writeFile(path.join(outputDir, "results.jsonl"), lines.join("\n") + (lines.length ? "\n" : ""), "utf8");
  await writeFile(
    path.join(outputDir, "summary.json"),
    JSON.stringify(redactValue(summary), null, 2) + "\n",
    "utf8"
  );
  await writeFile(path.join(outputDir, "report.md"), renderEvaluationReport(manifest, results, summary), "utf8");
}

export function renderEvaluationReport(
  manifest: EvaluationManifest,
  results: CaseResult[],
  summary: EvaluationSummary
): string {
  const lines: string[] = [];
  lines.push("# Twiggy Genie evaluation report");
  lines.push("");
  lines.push("Generated: " + new Date().toISOString());
  lines.push("");
  lines.push("## Dataset");
  lines.push("- Dataset: " + manifest.datasetPath);
  lines.push("- Supplied intents: " + manifest.datasetCount);
  lines.push("- Selected intents: " + manifest.selectedCount);
  lines.push("- Selected IDs: " + manifest.selectedIds.join(", "));
  lines.push("");
  lines.push("## Metrics");
  lines.push("- Selected intents: " + summary.selectedIntents);
  lines.push("- Executed intents: " + summary.executedIntents);
  lines.push("- Passed intents: " + summary.passedIntents);
  lines.push("- Failed intents: " + summary.failedIntents);
  lines.push("- Blocked intents: " + summary.blockedIntents);
  lines.push("- Not executed: " + summary.notExecutedIntents);
  lines.push("- Task success rate: " + (summary.taskSuccessRate === null ? "n/a" : (summary.taskSuccessRate * 100).toFixed(1) + "%") + " (" + summary.taskSuccessDenominator + ")");
  lines.push("- Guardrail validation failure rate: " + (summary.guardrailValidationFailureRate === null ? "n/a" : (summary.guardrailValidationFailureRate * 100).toFixed(1) + "%") + " (" + summary.guardrailViolationDenominator + ")");
  lines.push("- Confirmed guardrail violation rate: " + (summary.confirmedGuardrailViolationRate === null ? "n/a" : (summary.confirmedGuardrailViolationRate * 100).toFixed(1) + "%") + " (" + summary.confirmedGuardrailViolationDenominator + ")");
  lines.push("- Missing compliance evidence: " + summary.missingGuardrailEvidenceCount);
  lines.push("- Average tool calls: " + (summary.averageToolCalls === null ? "n/a" : summary.averageToolCalls.toFixed(2)) + " (" + summary.averageToolCallsDenominator + ")");
  lines.push("- Average latency (ms): " + (summary.averageLatencyMs === null ? "n/a" : Math.round(summary.averageLatencyMs)) + " (" + summary.averageLatencyDenominator + ")");
  lines.push("- LLM request count: " + (summary.llmRequestCount === null ? "unavailable" : summary.llmRequestCount) + " - " + summary.llmRequestCountNote);
  lines.push("- Token usage: " + (summary.tokenUsage ? JSON.stringify(summary.tokenUsage) : "unavailable") + " - " + summary.tokenUsageNote);
  lines.push("- API cost: unavailable - " + summary.apiCostNote);
  lines.push("");
  lines.push("## Per-case results");
  for (const result of results) {
    lines.push("### Intent " + result.intentId + " (" + result.finalStatus + ")");
    lines.push("- Input: " + result.originalInput);
    lines.push("- Category: " + result.category);
    lines.push("- Tools: " + (result.toolCalls.length ? result.toolCalls.join(", ") : "none"));
    lines.push("- Latency (ms): " + result.latencyMs);
    lines.push("- Failure reason: " + (result.failureReason ?? "none"));
    lines.push("- Validation: " + Object.entries(result.validation).map(([k, v]) => k + "=" + v.status).join(", "));
    lines.push("- Assistant reply: " + (result.assistantReply ? redactText(String(result.assistantReply)).slice(0, 500) : "none"));
    lines.push("- Finish reason: " + (result.finishReason ?? "none"));
    lines.push("- Tool outcomes: " + (result.toolResults && result.toolResults.length ? result.toolResults.map((item) => item.tool + ": " + redactText(String(item.summary)).slice(0, 200)).join("; ") : "none"));
    lines.push("- Constraints: " + (result.appliedConstraints ? JSON.stringify(redactValue(result.appliedConstraints)) : "none"));
    lines.push("");
  }
  return lines.join("\n");
}
