/** REQ-COST-008, REQ-COST-009: what a grid run would cost on AWS Lambda. Pure: no I/O. */

// ca-central-1, x86, on-demand, from the AWS price list (published 2026-12-10).
export const LAMBDA_PRICES = {
  region: "ca-central-1",
  gbSecondUsd: 0.0000166667,
  requestUsd: 0.0000002,
  freeGbSeconds: 400_000,
  freeRequests: 1_000_000,
} as const;

export const ALLOWANCE_SHARE = 0.8;

export interface Invocation {
  billedMs: number;
  memoryMb: number;
}

export interface Usage {
  gbSeconds: number;
  requests: number;
}

export interface RunCost {
  invocations: number;
  gbSeconds: number;
  requests: number;
  wouldCostUsd: number;
  afterFreeUsd: number;
  monthBefore: Usage;
  monthAfter: Usage;
}

export interface LedgerEntry {
  runId: string;
  month: string;
  shards: number;
  gbSeconds: number;
  requests: number;
  wouldCostUsd: number;
  afterFreeUsd: number;
}

export function parseLambdaReport(log: string): Invocation | undefined {
  const line = log.split("\n").find((l) => l.startsWith("REPORT RequestId:"));
  if (!line) return undefined;
  const billed = /Billed Duration: (\d+) ms/.exec(line);
  const memory = /Memory Size: (\d+) MB/.exec(line);
  if (!billed?.[1] || !memory?.[1]) return undefined;
  return { billedMs: Number(billed[1]), memoryMb: Number(memory[1]) };
}

export function gbSeconds(invocation: Invocation): number {
  return (invocation.billedMs / 1000) * (invocation.memoryMb / 1024);
}

export function monthOf(date: Date): string {
  return date.toISOString().slice(0, 7);
}

/** The part of `amount` that lands above `free`, when the month already used `before`. */
function pastFree(before: number, amount: number, free: number): number {
  return Math.max(0, before + amount - free) - Math.max(0, before - free);
}

export function runCost(invocations: Invocation[], monthBefore: Usage): RunCost {
  const gbs = invocations.reduce((total, i) => total + gbSeconds(i), 0);
  const requests = invocations.length;
  const price = (g: number, r: number): number =>
    g * LAMBDA_PRICES.gbSecondUsd + r * LAMBDA_PRICES.requestUsd;
  return {
    invocations: requests,
    gbSeconds: gbs,
    requests,
    wouldCostUsd: price(gbs, requests),
    afterFreeUsd: price(
      pastFree(monthBefore.gbSeconds, gbs, LAMBDA_PRICES.freeGbSeconds),
      pastFree(monthBefore.requests, requests, LAMBDA_PRICES.freeRequests),
    ),
    monthBefore,
    monthAfter: { gbSeconds: monthBefore.gbSeconds + gbs, requests: monthBefore.requests + requests },
  };
}

export interface AllowanceCheck {
  ok: boolean;
  worstCaseGbSeconds: number;
  totalGbSeconds: number;
  limitGbSeconds: number;
  message: string;
}

export function checkFreeAllowance(input: {
  monthGbSeconds: number;
  shards: number;
  memoryMb: number;
  timeoutMinutes: number;
}): AllowanceCheck {
  const worst = input.shards * gbSeconds({ billedMs: input.timeoutMinutes * 60_000, memoryMb: input.memoryMb });
  const total = input.monthGbSeconds + worst;
  const limit = LAMBDA_PRICES.freeGbSeconds * ALLOWANCE_SHARE;
  const ok = total <= limit;
  const numbers = `${Math.round(input.monthGbSeconds)} GB-s used this month + ${Math.round(worst)} GB-s worst case = ${Math.round(total)} of ${limit}`;
  return {
    ok,
    worstCaseGbSeconds: worst,
    totalGbSeconds: total,
    limitGbSeconds: limit,
    message: ok
      ? `Inside the free allowance guard: ${numbers}.`
      : `Refused: the run could pass 80% of the Lambda free allowance (${numbers}).`,
  };
}

const LEDGER_FIELDS = ["runId", "month", "shards", "gbSeconds", "requests", "wouldCostUsd", "afterFreeUsd"];

export function asLedgerEntry(value: unknown): LedgerEntry | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const fields = value as Record<string, unknown>;
  if (Object.keys(fields).some((key) => !LEDGER_FIELDS.includes(key))) return undefined;
  const { runId, month, shards, gbSeconds: gbs, requests, wouldCostUsd, afterFreeUsd } = fields;
  const amount = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0;
  if (typeof runId !== "string" || !/^[A-Za-z0-9-]{1,64}$/.test(runId)) return undefined;
  if (typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return undefined;
  if (!amount(shards) || !Number.isInteger(shards)) return undefined;
  if (!amount(gbs) || !amount(requests) || !amount(wouldCostUsd) || !amount(afterFreeUsd)) return undefined;
  return { runId, month, shards, gbSeconds: gbs, requests, wouldCostUsd, afterFreeUsd };
}

export function monthUsage(entries: LedgerEntry[], month: string): Usage {
  const seen = new Set<string>();
  const usage: Usage = { gbSeconds: 0, requests: 0 };
  for (const entry of entries) {
    if (entry.month !== month || seen.has(entry.runId)) continue;
    seen.add(entry.runId);
    usage.gbSeconds += entry.gbSeconds;
    usage.requests += entry.requests;
  }
  return usage;
}

export function renderRunCost(cost: RunCost, problems: string[]): string {
  const usd = (n: number, digits: number): string => `USD ${n.toFixed(digits)}`;
  const lines = [
    "### Would cost on AWS",
    "",
    `${cost.invocations} invocation(s), ${cost.gbSeconds.toFixed(1)} GB-s at ${LAMBDA_PRICES.region} on-demand prices.`,
    "",
    `**Would cost on AWS:** ${usd(cost.wouldCostUsd, 6)} · **After the free allowance:** ${usd(cost.afterFreeUsd, 2)}`,
    "",
    `This month: ${Math.round(cost.monthAfter.gbSeconds)} of ${LAMBDA_PRICES.freeGbSeconds} free GB-s, ${cost.monthAfter.requests} of ${LAMBDA_PRICES.freeRequests} free requests.`,
  ];
  if (problems.length > 0) lines.push("", ...problems.map((p) => `- ${p}`));
  return `${lines.join("\n")}\n`;
}
