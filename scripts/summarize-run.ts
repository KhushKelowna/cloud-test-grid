import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { type Invocation, type LedgerEntry, monthOf, parseLambdaReport, renderRunCost, runCost } from "../src/lib/cost.ts";
import { renderRunSummary, summarizeRun } from "../src/lib/run-summary.ts";
import { type ShardResult, asShardResult } from "../src/lib/shard-result.ts";
import { findFiles } from "./files.ts";

// REQ-RUN-011, REQ-COST-008: usage: summarize-run <dir with shard-*/result.json> <expected shards> [cost.json]
// Each shard folder may hold emulator.log with the Lambda REPORT line. The month's usage so far
// comes from GRID_RUN_ID, GRID_MONTH, MONTH_GB_SECONDS and MONTH_REQUESTS (set by the plan job).
const [dir, expectedText, costFile] = process.argv.slice(2);
const expected = Number(expectedText);
if (!dir || !Number.isInteger(expected) || expected < 1) {
  console.error("Usage: npm run summarize -- <results dir> <expected shards> [cost file]");
  process.exit(2);
}

const results: ShardResult[] = [];
const invocations: Invocation[] = [];
const costProblems: string[] = [];
for (const file of findFiles(dir, "result.json")) {
  let result: ShardResult | undefined;
  try {
    result = asShardResult(JSON.parse(readFileSync(file, "utf8")));
  } catch {
    console.warn(`Not JSON: ${file}`);
    continue;
  }
  if (!result) {
    console.warn(`Not a shard result: ${file}`);
    continue;
  }
  results.push(result);
  const logFile = join(dirname(file), "emulator.log");
  let report: Invocation | undefined;
  try {
    report = parseLambdaReport(readFileSync(logFile, "utf8"));
  } catch {
    report = undefined;
  }
  if (report) invocations.push(report);
  else costProblems.push(`shard ${result.shard} has no REPORT line, so its cost is missing`);
}

const nonNegative = (text: string | undefined): number => {
  const n = Number(text ?? "0");
  return Number.isFinite(n) && n >= 0 ? n : 0;
};
const cost = runCost(invocations, {
  gbSeconds: nonNegative(process.env.MONTH_GB_SECONDS),
  requests: nonNegative(process.env.MONTH_REQUESTS),
});

const summary = summarizeRun(results, expected);
const text = `${renderRunSummary(summary)}\n${renderRunCost(cost, costProblems)}`;
console.log(text);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);

if (costFile) {
  const month = /^\d{4}-\d{2}$/.test(process.env.GRID_MONTH ?? "") ? String(process.env.GRID_MONTH) : monthOf(new Date());
  const entry: LedgerEntry = {
    runId: process.env.GRID_RUN_ID ?? results[0]?.runId ?? "unknown",
    month,
    shards: expected,
    gbSeconds: cost.gbSeconds,
    requests: cost.requests,
    wouldCostUsd: cost.wouldCostUsd,
    afterFreeUsd: cost.afterFreeUsd,
  };
  mkdirSync(dirname(costFile), { recursive: true });
  writeFileSync(costFile, `${JSON.stringify(entry, null, 2)}\n`);
}
process.exit(summary.ok ? 0 : 1);
