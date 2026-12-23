import { appendFileSync } from "node:fs";
import { planRun, runIdFor } from "../src/lib/plan.ts";

// REQ-RUN-005: turn the workflow inputs into a job matrix (one shard event per job).
const runId = runIdFor(process.env.GITHUB_RUN_ID ?? "local", process.env.GITHUB_RUN_ATTEMPT ?? "1");
const plan = planRun({
  runId,
  shards: process.env.GRID_SHARDS ?? "4",
  repeatEach: process.env.GRID_REPEAT_EACH ?? "1",
});
if (!plan.ok) {
  console.error(`Cannot plan the run: ${plan.error}`);
  process.exit(1);
}
const matrix = JSON.stringify({ include: plan.events.map((event) => ({ shard: event.shard, event: JSON.stringify(event) })) });
console.log(`Run ${runId}: ${plan.events.length} shard(s), repeat each ${plan.events[0]?.repeatEach ?? 1}`);
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `matrix=${matrix}\nrun-id=${runId}\nshards=${plan.events.length}\n`);
} else {
  console.log(matrix);
}
