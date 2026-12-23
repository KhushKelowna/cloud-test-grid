import { appendFileSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { renderRunSummary, summarizeRun } from "../src/lib/run-summary.ts";
import { type ShardResult, asShardResult } from "../src/lib/shard-result.ts";

// REQ-RUN-011: usage: summarize-run <dir with shard-*/result.json> <expected shards>
const [dir, expectedText] = process.argv.slice(2);
const expected = Number(expectedText);
if (!dir || !Number.isInteger(expected) || expected < 1) {
  console.error("Usage: npm run summarize -- <results dir> <expected shards>");
  process.exit(2);
}

function findResults(root: string): string[] {
  return readdirSync(root).flatMap((name) => {
    const path = join(root, name);
    if (statSync(path).isDirectory()) return findResults(path);
    return name === "result.json" ? [path] : [];
  });
}

const results: ShardResult[] = [];
for (const file of findResults(dir)) {
  try {
    const result = asShardResult(JSON.parse(readFileSync(file, "utf8")));
    if (result) results.push(result);
    else console.warn(`Not a shard result: ${file}`);
  } catch {
    console.warn(`Not JSON: ${file}`);
  }
}

const summary = summarizeRun(results, expected);
const text = renderRunSummary(summary);
console.log(text);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
process.exit(summary.ok ? 0 : 1);
