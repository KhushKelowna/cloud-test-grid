import { describe, expect, it } from "vitest";
import { asShardResult, checkEmulatedShard, shardResult } from "./shard-result.ts";

const event = { runId: "r", shard: 1, shards: 2, repeatEach: 1 };

describe("shardResult", () => {
  it("REQ-RUN-010: reports passed when no test failed", () => {
    const report = { stats: { expected: 4, unexpected: 0, flaky: 1, skipped: 2, duration: 1234.5 } };
    expect(shardResult(event, report, "runs/r/shard-1-of-2.zip")).toEqual({
      runId: "r",
      shard: 1,
      shards: 2,
      status: "passed",
      passed: 4,
      failed: 0,
      flaky: 1,
      skipped: 2,
      durationMs: 1235,
      reportKey: "runs/r/shard-1-of-2.zip",
    });
  });

  it("REQ-RUN-010: reports failed when a test failed", () => {
    const report = { stats: { expected: 1, unexpected: 2, flaky: 0, skipped: 0, duration: 10 } };
    expect(shardResult(event, report, null)).toMatchObject({ status: "failed", failed: 2, reportKey: null });
  });

  it("REQ-RUN-010: reports error when there is no report", () => {
    expect(shardResult(event, undefined, null)).toMatchObject({
      status: "error",
      passed: 0,
      failed: 0,
      durationMs: 0,
    });
  });

  it("REQ-RUN-010: reports error when a test file did not load, though no test failed", () => {
    const report = {
      errors: [{ message: "Error: Cannot find module './missing.ts'" }],
      stats: { expected: 0, unexpected: 0, flaky: 0, skipped: 0, duration: 89 },
    };
    expect(shardResult(event, report, null)).toMatchObject({ status: "error", passed: 0 });
  });

  it("REQ-RUN-010: reports passed for a shard with no tests of its own and no errors", () => {
    const report = { errors: [], stats: { expected: 0, unexpected: 0, flaky: 0, skipped: 0, duration: 41 } };
    expect(shardResult(event, report, null).status).toBe("passed");
  });

  it("REQ-RUN-010: reports error when the report has no usable stats", () => {
    expect(shardResult(event, { stats: { expected: "4" } }, null).status).toBe("error");
    expect(shardResult(event, "not json", null).status).toBe("error");
  });
});

describe("checkEmulatedShard", () => {
  const good = {
    runId: "ci-1", shard: 1, shards: 1, status: "passed", passed: 5, failed: 0,
    flaky: 0, skipped: 0, durationMs: 9000, reportKey: null,
  };

  it("REQ-CI-002: accepts a result with the REQ-RUN-010 shape where every test passed", () => {
    expect(checkEmulatedShard(good)).toEqual([]);
  });

  it("REQ-CI-002: refuses a shard with a failed test", () => {
    expect(checkEmulatedShard({ ...good, status: "failed", failed: 1 })).toContain("1 test(s) failed");
  });

  it("REQ-CI-002: refuses an error status or no passed test", () => {
    expect(checkEmulatedShard({ ...good, status: "error" })).toContain("status is error");
    expect(checkEmulatedShard({ ...good, passed: 0 })).toContain("no test passed");
  });

  it("REQ-CI-002: refuses a result with a missing or extra field", () => {
    const missing: Record<string, unknown> = { ...good };
    delete missing.durationMs;
    expect(checkEmulatedShard(missing).join()).toContain("durationMs");
    expect(checkEmulatedShard({ ...good, extra: 1 }).join()).toContain("extra");
  });

  it("REQ-CI-002: refuses something that is not a result, such as a Lambda error", () => {
    expect(checkEmulatedShard({ errorType: "Error", errorMessage: "boom" }).length).toBeGreaterThan(0);
    expect(checkEmulatedShard(null)).toEqual(["result is not an object"]);
  });
});

describe("asShardResult", () => {
  const good = {
    runId: "r", shard: 2, shards: 3, status: "passed", passed: 1, failed: 0,
    flaky: 0, skipped: 0, durationMs: 5, reportKey: null,
  };

  it("REQ-RUN-011: accepts a shard result, including an errored one", () => {
    expect(asShardResult(good)).toEqual(good);
    expect(asShardResult({ ...good, status: "error" })?.status).toBe("error");
  });

  it("REQ-RUN-011: rejects anything else", () => {
    expect(asShardResult({ errorType: "Error" })).toBeUndefined();
    expect(asShardResult({ ...good, status: "odd" })).toBeUndefined();
    expect(asShardResult([])).toBeUndefined();
  });
});
