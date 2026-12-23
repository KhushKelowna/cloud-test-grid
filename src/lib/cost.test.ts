import { describe, expect, it } from "vitest";
import {
  LAMBDA_PRICES,
  asLedgerEntry,
  checkFreeAllowance,
  gbSeconds,
  monthOf,
  monthUsage,
  parseLambdaReport,
  renderRunCost,
  runCost,
} from "./cost.ts";

const reportLine =
  "REPORT RequestId: c55b6201-e15e-4db7-985c-166aae5c62af\tInit Duration: 0.09 ms\tDuration: 8770.74 ms\tBilled Duration: 8771 ms\tMemory Size: 3008 MB\tMax Memory Used: 3008 MB\t";

describe("parseLambdaReport", () => {
  it("REQ-COST-008: reads billed duration and memory from the REPORT line", () => {
    const log = `START RequestId: x\nsome output\n${reportLine}\n`;
    expect(parseLambdaReport(log)).toEqual({ billedMs: 8771, memoryMb: 3008 });
  });

  it("REQ-COST-008: returns undefined when there is no REPORT line", () => {
    expect(parseLambdaReport("START RequestId: x\nEND RequestId: x\n")).toBeUndefined();
    expect(parseLambdaReport("REPORT RequestId: x\tDuration: 5 ms\t")).toBeUndefined();
  });
});

describe("gbSeconds", () => {
  it("REQ-COST-008: is seconds times gigabytes of memory", () => {
    expect(gbSeconds({ billedMs: 1000, memoryMb: 1024 })).toBe(1);
    expect(gbSeconds({ billedMs: 8771, memoryMb: 3008 })).toBeCloseTo(25.765, 3);
  });
});

describe("monthOf", () => {
  it("REQ-COST-009: gives the UTC month", () => {
    expect(monthOf(new Date("2026-12-31T23:59:59Z"))).toBe("2026-12");
    expect(monthOf(new Date("2027-01-01T00:00:00Z"))).toBe("2027-01");
  });
});

describe("runCost", () => {
  const shard = { billedMs: 10_000, memoryMb: 1024 }; // 10 GB-s

  it("REQ-COST-008: prices GB-seconds and requests at the on-demand price", () => {
    const cost = runCost([shard, shard], { gbSeconds: 0, requests: 0 });
    expect(cost.gbSeconds).toBe(20);
    expect(cost.requests).toBe(2);
    expect(cost.wouldCostUsd).toBeCloseTo(20 * LAMBDA_PRICES.gbSecondUsd + 2 * LAMBDA_PRICES.requestUsd, 12);
  });

  it("REQ-COST-008: costs nothing after the free allowance while the month stays inside it", () => {
    const cost = runCost([shard], { gbSeconds: 1000, requests: 50 });
    expect(cost.afterFreeUsd).toBe(0);
    expect(cost.monthAfter).toEqual({ gbSeconds: 1010, requests: 51 });
  });

  it("REQ-COST-008: charges only the part of the run past the free allowance", () => {
    const cost = runCost([shard], { gbSeconds: 399_995, requests: 0 });
    expect(cost.afterFreeUsd).toBeCloseTo(5 * LAMBDA_PRICES.gbSecondUsd, 12);
    const over = runCost([shard], { gbSeconds: 500_000, requests: 1_000_000 });
    expect(over.afterFreeUsd).toBeCloseTo(over.wouldCostUsd, 12);
  });
});

describe("checkFreeAllowance", () => {
  const run = { shards: 4, memoryMb: 3008, timeoutMinutes: 15 };
  const worstCase = 4 * (3008 / 1024) * 15 * 60;

  it("REQ-COST-009: adds the run's worst case to this month's GB-seconds", () => {
    const check = checkFreeAllowance({ ...run, monthGbSeconds: 1000 });
    expect(check.ok).toBe(true);
    expect(check.worstCaseGbSeconds).toBeCloseTo(worstCase, 6);
    expect(check.totalGbSeconds).toBeCloseTo(1000 + worstCase, 6);
    expect(check.limitGbSeconds).toBe(320_000);
  });

  it("REQ-COST-009: refuses a run that could pass 80% of the free allowance", () => {
    expect(checkFreeAllowance({ ...run, monthGbSeconds: 320_000 - worstCase }).ok).toBe(true);
    const check = checkFreeAllowance({ ...run, monthGbSeconds: 320_001 - worstCase });
    expect(check.ok).toBe(false);
    expect(check.message).toContain("80%");
  });
});

describe("ledger", () => {
  const entry = {
    runId: "gh-1-1", month: "2026-12", shards: 4, gbSeconds: 100.5, requests: 4,
    wouldCostUsd: 0.0017, afterFreeUsd: 0,
  };

  it("REQ-COST-008: accepts a ledger entry and refuses anything else", () => {
    expect(asLedgerEntry(entry)).toEqual(entry);
    expect(asLedgerEntry({ ...entry, month: "December" })).toBeUndefined();
    expect(asLedgerEntry({ ...entry, gbSeconds: -1 })).toBeUndefined();
    expect(asLedgerEntry({ ...entry, extra: true })).toBeUndefined();
    expect(asLedgerEntry(null)).toBeUndefined();
  });

  it("REQ-COST-009: sums only this month's entries, each run once", () => {
    const usage = monthUsage(
      [entry, { ...entry }, { ...entry, runId: "gh-2-1" }, { ...entry, runId: "gh-3-1", month: "2026-11" }],
      "2026-12",
    );
    expect(usage).toEqual({ gbSeconds: 201, requests: 8 });
  });
});

describe("renderRunCost", () => {
  it("REQ-COST-008: shows the would-cost, the after-free amount and missing reports", () => {
    const cost = runCost([{ billedMs: 8771, memoryMb: 3008 }], { gbSeconds: 0, requests: 0 });
    const text = renderRunCost(cost, ["shard 2 has no REPORT line"]);
    expect(text).toContain("Would cost on AWS");
    expect(text).toContain("25.8 GB-s");
    expect(text).toContain("USD 0.000430");
    expect(text).toContain("After the free allowance:** USD 0.00");
    expect(text).toContain("- shard 2 has no REPORT line");
  });
});
