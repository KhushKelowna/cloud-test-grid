import { appendFileSync, readFileSync } from "node:fs";
import { type LedgerEntry, asLedgerEntry, checkFreeAllowance, monthOf, monthUsage } from "../src/lib/cost.ts";
import { RUNNER_MEMORY_MB, RUNNER_TIMEOUT_MINUTES } from "../src/infra/names.ts";
import { findFiles } from "./files.ts";

// REQ-COST-009: usage: check-allowance <ledger dir with */cost.json> <shards>
const [dir, shardsText] = process.argv.slice(2);
const shards = Number(shardsText);
if (!dir || !Number.isInteger(shards) || shards < 1) {
  console.error("Usage: npm run check:allowance -- <ledger dir> <shards>");
  process.exit(2);
}

const entries: LedgerEntry[] = [];
for (const file of findFiles(dir, "cost.json")) {
  try {
    const entry = asLedgerEntry(JSON.parse(readFileSync(file, "utf8")));
    if (entry) entries.push(entry);
    else console.warn(`Not a ledger entry: ${file}`);
  } catch {
    console.warn(`Not JSON: ${file}`);
  }
}

const month = monthOf(new Date());
const usage = monthUsage(entries, month);
const check = checkFreeAllowance({
  monthGbSeconds: usage.gbSeconds,
  shards,
  memoryMb: RUNNER_MEMORY_MB,
  timeoutMinutes: RUNNER_TIMEOUT_MINUTES,
});
console.log(`${entries.length} ledger entr${entries.length === 1 ? "y" : "ies"} read. ${check.message}`);
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    `month=${month}\nmonth-gb-seconds=${usage.gbSeconds}\nmonth-requests=${usage.requests}\n`,
  );
}
process.exit(check.ok ? 0 : 1);
