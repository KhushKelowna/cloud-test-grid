import { describe, expect, it } from "vitest";
import type { ShardResult } from "./shard-result.ts";
import { renderRunSummary, summarizeRun } from "./run-summary.ts";

function shard(n: number, overrides: Partial<ShardResult> = {}): ShardResult {
  return {
    runId: "gh-1-1", shard: n, shards: 3, status: "passed", passed: 3, failed: 0,
    flaky: 0, skipped: 0, durationMs: 1000 * n, reportKey: null, ...overrides,
  };
}

describe("summarizeRun", () => {
  it("REQ-RUN-011: adds up tests and works out the speed-up", () => {
    const summary = summarizeRun([shard(1), shard(2), shard(3, { failed: 1, flaky: 2, status: "failed" })], 3);
    expect(summary).toMatchObject({
      ok: true,
      passed: 9,
      failed: 1,
      flaky: 2,
      skipped: 0,
      totalMs: 6000,
      longestMs: 3000,
      speedup: 2,
      problems: [],
    });
  });

  it("REQ-RUN-011: sorts shards by number", () => {
    const summary = summarizeRun([shard(3), shard(1), shard(2)], 3);
    expect(summary.shards.map((s) => s.shard)).toEqual([1, 2, 3]);
  });

  it("REQ-RUN-011: fails the run when a shard is missing", () => {
    const summary = summarizeRun([shard(1), shard(3)], 3);
    expect(summary.ok).toBe(false);
    expect(summary.problems).toContain("shard 2 of 3 has no result");
  });

  it("REQ-RUN-011: fails the run when a shard errored", () => {
    const summary = summarizeRun([shard(1, { status: "error" }), shard(2), shard(3)], 3);
    expect(summary.ok).toBe(false);
    expect(summary.problems).toContain("shard 1 of 3 errored");
  });

  it("REQ-RUN-011: failed tests alone do not fail the run", () => {
    expect(summarizeRun([shard(1, { status: "failed", failed: 2 })], 1).ok).toBe(true);
  });

  it("REQ-RUN-011: reports a speed-up of 1 when nothing ran", () => {
    const summary = summarizeRun([shard(1, { durationMs: 0 })], 1);
    expect(summary.speedup).toBe(1);
  });
});

describe("renderRunSummary", () => {
  it("REQ-RUN-011: shows the totals and one row per shard", () => {
    const text = renderRunSummary(summarizeRun([shard(1), shard(2)], 2));
    expect(text).toContain("| 1 | passed | 3 | 0 | 0 | 0 | 1.0 s |");
    expect(text).toContain("| 2 | passed | 3 | 0 | 0 | 0 | 2.0 s |");
    expect(text).toContain("**Speed-up:** 1.5x");
    expect(text).toContain("6 passed, 0 failed, 0 flaky, 0 skipped");
  });

  it("REQ-RUN-011: lists problems when the run failed", () => {
    const text = renderRunSummary(summarizeRun([], 1));
    expect(text).toContain("shard 1 of 1 has no result");
  });
});
