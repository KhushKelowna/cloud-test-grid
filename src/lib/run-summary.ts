import type { ShardResult } from "./shard-result.ts";

/** REQ-RUN-011: totals, speed-up and problems for a grid run. Pure: no I/O. */
export interface RunSummary {
  ok: boolean;
  shards: ShardResult[];
  expectedShards: number;
  passed: number;
  failed: number;
  flaky: number;
  skipped: number;
  totalMs: number;
  longestMs: number;
  speedup: number;
  problems: string[];
}

export function summarizeRun(results: ShardResult[], expectedShards: number): RunSummary {
  const shards = [...results].sort((a, b) => a.shard - b.shard);
  const problems: string[] = [];
  for (let n = 1; n <= expectedShards; n++) {
    const result = shards.find((s) => s.shard === n);
    if (!result) problems.push(`shard ${n} of ${expectedShards} has no result`);
    else if (result.status === "error") problems.push(`shard ${n} of ${expectedShards} errored`);
  }
  const sum = (pick: (s: ShardResult) => number): number =>
    shards.reduce((total, s) => total + pick(s), 0);
  const totalMs = sum((s) => s.durationMs);
  const longestMs = shards.reduce((max, s) => Math.max(max, s.durationMs), 0);
  return {
    ok: problems.length === 0,
    shards,
    expectedShards,
    passed: sum((s) => s.passed),
    failed: sum((s) => s.failed),
    flaky: sum((s) => s.flaky),
    skipped: sum((s) => s.skipped),
    totalMs,
    longestMs,
    speedup: longestMs > 0 ? Math.round((totalMs / longestMs) * 10) / 10 : 1,
    problems,
  };
}

const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;

export function renderRunSummary(summary: RunSummary): string {
  const lines = [
    `## Grid run: ${summary.ok ? "complete" : "incomplete"}`,
    "",
    `${summary.passed} passed, ${summary.failed} failed, ${summary.flaky} flaky, ${summary.skipped} skipped across ${summary.expectedShards} shard(s).`,
    "",
    `**One runner:** ${seconds(summary.totalMs)} · **Grid (longest shard):** ${seconds(summary.longestMs)} · **Speed-up:** ${summary.speedup}x`,
    "",
    "| Shard | Status | Passed | Failed | Flaky | Skipped | Duration |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...summary.shards.map(
      (s) =>
        `| ${s.shard} | ${s.status} | ${s.passed} | ${s.failed} | ${s.flaky} | ${s.skipped} | ${seconds(s.durationMs)} |`,
    ),
  ];
  if (summary.problems.length > 0) {
    lines.push("", "**Problems:**", ...summary.problems.map((p) => `- ${p}`));
  }
  lines.push("", "Shards ran in the AWS Lambda runtime interface emulator on GitHub Actions, not in AWS.");
  return `${lines.join("\n")}\n`;
}
