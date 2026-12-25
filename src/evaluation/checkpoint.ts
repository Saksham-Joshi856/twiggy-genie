import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { CaseResult } from "./types.ts";

export type Checkpoint = {
  version: 1;
  baseUrl: string;
  datasetPath: string;
  datasetHash: string;
  executionMode: string;
  selectedIds: number[];
  model?: string | null;
  deploymentCommit?: string | null;
  deploymentCommitVerified?: boolean;
  results: Record<string, CaseResult>;
  updatedAt: string;
};

export async function readCheckpoint(filePath: string): Promise<Checkpoint | null> {
  try {
    const raw = await readFile(filePath, "utf8");
    const parsed = JSON.parse(raw) as Checkpoint;
    if (parsed.version !== 1 || !parsed.results) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function writeCheckpoint(filePath: string, checkpoint: Checkpoint): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, JSON.stringify(checkpoint, null, 2) + "\n", "utf8");
}

export function checkpointPath(outputDir: string): string {
  return path.join(outputDir, "checkpoint.json");
}

export function isCompleted(result: CaseResult | undefined): boolean {
  return !!result && (result.finalStatus === "passed" || result.finalStatus === "failed" || result.finalStatus === "blocked");
}
