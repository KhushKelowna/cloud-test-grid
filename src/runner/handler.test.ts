import { describe, expect, it, vi } from "vitest";
import { type Deps, runShard } from "./handler.ts";

const stats = { stats: { expected: 3, unexpected: 0, flaky: 0, skipped: 0, duration: 900 } };

function deps(overrides: Partial<Deps> = {}): Deps {
  return {
    runPlaywright: vi.fn(async () => 0),
    readText: vi.fn(async () => JSON.stringify(stats)),
    readBytes: vi.fn(async () => new Uint8Array([1, 2, 3])),
    upload: vi.fn(async () => undefined),
    bucket: "bucket",
    ...overrides,
  };
}

describe("runShard", () => {
  it("REQ-RUN-003: refuses a bad event before Playwright starts", async () => {
    const d = deps();
    await expect(runShard({ runId: "a", shard: 2, shards: 1 }, d)).rejects.toThrow("shard");
    expect(d.runPlaywright).not.toHaveBeenCalled();
  });

  it("REQ-RUN-004: runs the smoke tests of its shard with the grid config", async () => {
    const d = deps();
    await runShard({ runId: "a", shard: 1, shards: 2 }, d);
    expect(d.runPlaywright).toHaveBeenCalledWith(
      expect.arrayContaining(["--config", "grid.config.ts", "--grep", "@smoke", "--shard", "1/2"]),
    );
  });

  it("REQ-RUN-010: uploads the blob report and returns its key", async () => {
    const d = deps();
    const result = await runShard({ runId: "a", shard: 1, shards: 2 }, d);
    expect(d.upload).toHaveBeenCalledWith("bucket", "runs/a/shard-1-of-2.zip", new Uint8Array([1, 2, 3]));
    expect(result).toMatchObject({ status: "passed", passed: 3, reportKey: "runs/a/shard-1-of-2.zip" });
  });

  it("REQ-RUN-010: skips the upload without a bucket", async () => {
    const d = deps({ bucket: undefined });
    const result = await runShard({ runId: "a", shard: 1, shards: 1 }, d);
    expect(d.upload).not.toHaveBeenCalled();
    expect(result.reportKey).toBeNull();
  });

  it("REQ-RUN-010: reports a failing shard as failed, not as an error", async () => {
    const failing = { stats: { ...stats.stats, unexpected: 1 } };
    const d = deps({ runPlaywright: vi.fn(async () => 1), readText: vi.fn(async () => JSON.stringify(failing)) });
    expect((await runShard({ runId: "a", shard: 1, shards: 1 }, d)).status).toBe("failed");
  });

  it("REQ-RUN-010: reports error when Playwright wrote no report", async () => {
    const d = deps({ readText: vi.fn(async () => undefined), readBytes: vi.fn(async () => undefined) });
    const result = await runShard({ runId: "a", shard: 1, shards: 1 }, d);
    expect(result.status).toBe("error");
    expect(d.upload).not.toHaveBeenCalled();
  });
});
