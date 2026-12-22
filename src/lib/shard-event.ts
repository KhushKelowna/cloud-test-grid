/** REQ-RUN-003: the event that asks the runner for one shard. Pure: no I/O. */

export const MAX_SHARDS = 10; // REQ-RUN-005
export const MAX_REPEAT_EACH = 20;

export interface ShardEvent {
  runId: string;
  shard: number;
  shards: number;
  repeatEach: number;
}

export type ParseResult = { ok: true; event: ShardEvent } | { ok: false; error: string };

const RUN_ID = /^[A-Za-z0-9-]{1,64}$/;
const KNOWN_FIELDS = new Set(["runId", "shard", "shards", "repeatEach"]);

function intIn(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

export function parseShardEvent(input: unknown): ParseResult {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { ok: false, error: "event must be an object" };
  }
  const fields = input as Record<string, unknown>;
  const unknown = Object.keys(fields).filter((key) => !KNOWN_FIELDS.has(key));
  if (unknown.length > 0) {
    return { ok: false, error: `unknown field(s): ${unknown.join(", ")}` };
  }
  const { runId, shard, shards } = fields;
  const repeatEach = fields.repeatEach ?? 1;
  if (typeof runId !== "string" || !RUN_ID.test(runId)) {
    return { ok: false, error: "runId must be 1 to 64 letters, digits or dashes" };
  }
  if (!intIn(shards, 1, MAX_SHARDS)) {
    return { ok: false, error: `shards must be a whole number from 1 to ${MAX_SHARDS}` };
  }
  if (!intIn(shard, 1, shards)) {
    return { ok: false, error: `shard must be a whole number from 1 to ${shards}` };
  }
  if (!intIn(repeatEach, 1, MAX_REPEAT_EACH)) {
    return { ok: false, error: `repeatEach must be a whole number from 1 to ${MAX_REPEAT_EACH}` };
  }
  return { ok: true, event: { runId, shard, shards, repeatEach } };
}

/** REQ-RUN-004: the Playwright arguments for one shard of the read-only tests. */
export function playwrightArgs(event: ShardEvent, configPath: string): string[] {
  return [
    "test",
    "--config",
    configPath,
    "--project",
    "chromium",
    "--grep",
    "@smoke",
    "--shard",
    `${event.shard}/${event.shards}`,
    "--repeat-each",
    String(event.repeatEach),
  ];
}

/** REQ-RUN-010: where a shard's blob report goes in the report bucket. */
export function reportKey(event: ShardEvent): string {
  return `runs/${event.runId}/shard-${event.shard}-of-${event.shards}.zip`;
}
