import type { ShardEvent } from "./shard-event.ts";

/** REQ-RUN-010: what the runner returns for one shard. Pure: no I/O. */
export interface ShardResult {
  runId: string;
  shard: number;
  shards: number;
  status: "passed" | "failed" | "error";
  passed: number;
  failed: number;
  flaky: number;
  skipped: number;
  durationMs: number;
  reportKey: string | null;
}

interface Stats {
  expected: number;
  unexpected: number;
  flaky: number;
  skipped: number;
  duration: number;
}

function readStats(report: unknown): Stats | undefined {
  if (typeof report !== "object" || report === null) return undefined;
  const stats = (report as { stats?: unknown }).stats;
  if (typeof stats !== "object" || stats === null) return undefined;
  const s = stats as Record<string, unknown>;
  const keys = ["expected", "unexpected", "flaky", "skipped", "duration"] as const;
  if (!keys.every((key) => typeof s[key] === "number" && Number.isFinite(s[key]))) {
    return undefined;
  }
  return s as unknown as Stats;
}

/** Errors outside any test, such as a file that does not load. Playwright still writes stats of 0. */
function hasRunErrors(report: unknown): boolean {
  if (typeof report !== "object" || report === null) return false;
  const { errors } = report as { errors?: unknown };
  return Array.isArray(errors) && errors.length > 0;
}

/** Builds the result from Playwright's JSON report (`undefined` when there is none). */
export function shardResult(
  event: ShardEvent,
  report: unknown,
  key: string | null,
): ShardResult {
  const base = { runId: event.runId, shard: event.shard, shards: event.shards, reportKey: key };
  const stats = readStats(report);
  if (!stats) {
    return { ...base, status: "error", passed: 0, failed: 0, flaky: 0, skipped: 0, durationMs: 0 };
  }
  return {
    ...base,
    status: hasRunErrors(report) ? "error" : stats.unexpected > 0 ? "failed" : "passed",
    passed: stats.expected,
    failed: stats.unexpected,
    flaky: stats.flaky,
    skipped: stats.skipped,
    durationMs: Math.round(stats.duration),
  };
}

const RESULT_FIELDS: Record<keyof ShardResult, "string" | "number" | "nullable-string"> = {
  runId: "string",
  shard: "number",
  shards: "number",
  status: "string",
  passed: "number",
  failed: "number",
  flaky: "number",
  skipped: "number",
  durationMs: "number",
  reportKey: "nullable-string",
};

function shapeProblems(fields: Record<string, unknown>): string[] {
  const problems: string[] = [];
  for (const [name, kind] of Object.entries(RESULT_FIELDS)) {
    const value = fields[name];
    const ok =
      kind === "nullable-string"
        ? value === null || typeof value === "string"
        : typeof value === kind;
    if (!ok) problems.push(`${name} is missing or not a ${kind}`);
  }
  for (const name of Object.keys(fields)) {
    if (!(name in RESULT_FIELDS)) problems.push(`unexpected field ${name}`);
  }
  if (!["passed", "failed", "error"].includes(String(fields.status))) {
    problems.push("status is not passed, failed or error");
  }
  return problems;
}

/** REQ-RUN-011: a shard result read back from a file, or undefined if it isn't one. */
export function asShardResult(value: unknown): ShardResult | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  return shapeProblems(value as Record<string, unknown>).length === 0
    ? (value as ShardResult)
    : undefined;
}

/**
 * REQ-CI-002: problems with a shard result returned by the emulated runner in CI.
 * An empty list means it has the REQ-RUN-010 shape, did not error, and passed a test.
 */
export function checkEmulatedShard(result: unknown): string[] {
  if (typeof result !== "object" || result === null || Array.isArray(result)) {
    return ["result is not an object"];
  }
  const fields = result as Record<string, unknown>;
  const problems = shapeProblems(fields).filter((p) => !p.startsWith("status is not"));
  if (fields.status === "error") problems.push("status is error");
  else if (!["passed", "failed"].includes(String(fields.status))) problems.push("status is not passed or failed");
  if (typeof fields.passed === "number" && fields.passed < 1) problems.push("no test passed");
  if (typeof fields.failed === "number" && fields.failed > 0) problems.push(`${fields.failed} test(s) failed`);
  return problems;
}
