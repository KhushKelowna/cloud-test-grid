import { describe, expect, it } from "vitest";
import { planRun, runIdFor } from "./plan.ts";

describe("runIdFor", () => {
  it("REQ-RUN-005: names the run after the workflow run and attempt", () => {
    expect(runIdFor("123456", "2")).toBe("gh-123456-2");
  });
});

describe("planRun", () => {
  it("REQ-RUN-005: makes one shard event per shard with the same run ID", () => {
    expect(planRun({ runId: "gh-1-1", shards: "3", repeatEach: "2" })).toEqual({
      ok: true,
      events: [
        { runId: "gh-1-1", shard: 1, shards: 3, repeatEach: 2 },
        { runId: "gh-1-1", shard: 2, shards: 3, repeatEach: 2 },
        { runId: "gh-1-1", shard: 3, shards: 3, repeatEach: 2 },
      ],
    });
  });

  it("REQ-RUN-005: defaults repeatEach to 1 when it is empty", () => {
    const plan = planRun({ runId: "r", shards: "1", repeatEach: "" });
    expect(plan.ok && plan.events[0]?.repeatEach).toBe(1);
  });

  it.each([
    ["11 shards", "11", "1", "shards"],
    ["0 shards", "0", "1", "shards"],
    ["a non-number", "four", "1", "shards"],
    ["a fraction", "2.5", "1", "shards"],
    ["repeatEach 21", "2", "21", "repeatEach"],
  ])("REQ-RUN-005: refuses %s", (_name, shards, repeatEach, field) => {
    const plan = planRun({ runId: "r", shards, repeatEach });
    expect(plan.ok).toBe(false);
    expect(plan.ok ? "" : plan.error).toContain(field);
  });

  it("REQ-RUN-005: refuses a bad run ID", () => {
    expect(planRun({ runId: "a b", shards: "1", repeatEach: "1" }).ok).toBe(false);
  });
});
