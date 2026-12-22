import { describe, expect, it } from "vitest";
import { parseShardEvent, playwrightArgs, reportKey } from "./shard-event.ts";

describe("parseShardEvent", () => {
  it("REQ-RUN-003: accepts a valid event and defaults repeatEach to 1", () => {
    expect(parseShardEvent({ runId: "run-1", shard: 2, shards: 3 })).toEqual({
      ok: true,
      event: { runId: "run-1", shard: 2, shards: 3, repeatEach: 1 },
    });
  });

  it("REQ-RUN-003: keeps repeatEach when given", () => {
    const result = parseShardEvent({ runId: "a", shard: 1, shards: 1, repeatEach: 20 });
    expect(result.ok && result.event.repeatEach).toBe(20);
  });

  it.each([
    ["a non-object", "nope", "event must be an object"],
    ["a missing runId", { shard: 1, shards: 1 }, "runId"],
    ["a runId with a slash", { runId: "a/b", shard: 1, shards: 1 }, "runId"],
    ["a runId over 64 characters", { runId: "a".repeat(65), shard: 1, shards: 1 }, "runId"],
    ["shard 0", { runId: "a", shard: 0, shards: 1 }, "shard"],
    ["shard above shards", { runId: "a", shard: 3, shards: 2 }, "shard"],
    ["a fractional shard", { runId: "a", shard: 1.5, shards: 2 }, "shard"],
    ["11 shards", { runId: "a", shard: 1, shards: 11 }, "shards"],
    ["repeatEach 21", { runId: "a", shard: 1, shards: 1, repeatEach: 21 }, "repeatEach"],
    ["a string shard", { runId: "a", shard: "1", shards: 1 }, "shard"],
  ])("REQ-RUN-003: refuses %s", (_name, input, field) => {
    const result = parseShardEvent(input);
    expect(result.ok).toBe(false);
    expect(result.ok ? "" : result.error).toContain(field);
  });

  it("REQ-RUN-003: refuses unknown fields, so a typo can't be ignored", () => {
    const result = parseShardEvent({ runId: "a", shard: 1, shards: 1, grep: "@slow" });
    expect(result.ok ? "" : result.error).toContain("grep");
  });
});

describe("playwrightArgs", () => {
  it("REQ-RUN-004: runs only the chromium smoke tests of one shard", () => {
    expect(
      playwrightArgs({ runId: "a", shard: 2, shards: 5, repeatEach: 1 }, "grid.config.ts"),
    ).toEqual([
      "test",
      "--config",
      "grid.config.ts",
      "--project",
      "chromium",
      "--grep",
      "@smoke",
      "--shard",
      "2/5",
      "--repeat-each",
      "1",
    ]);
  });

  it("REQ-RUN-007: passes repeatEach through for a flake hunt", () => {
    const args = playwrightArgs({ runId: "a", shard: 1, shards: 1, repeatEach: 5 }, "c.ts");
    expect(args.slice(-2)).toEqual(["--repeat-each", "5"]);
  });
});

describe("reportKey", () => {
  it("REQ-RUN-010: puts each shard's blob report under its run", () => {
    expect(reportKey({ runId: "run-7", shard: 3, shards: 10, repeatEach: 1 })).toBe(
      "runs/run-7/shard-3-of-10.zip",
    );
  });
});
