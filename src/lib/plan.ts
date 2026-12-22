import { type ShardEvent, parseShardEvent } from "./shard-event.ts";

/** REQ-RUN-005: plan a grid run from the workflow's inputs. Pure: no I/O. */

export type PlanResult = { ok: true; events: ShardEvent[] } | { ok: false; error: string };

export function runIdFor(workflowRunId: string, attempt: string): string {
  return `gh-${workflowRunId}-${attempt}`;
}

function wholeNumber(text: string): number | undefined {
  return /^\d+$/.test(text.trim()) ? Number(text.trim()) : undefined;
}

export function planRun(input: { runId: string; shards: string; repeatEach: string }): PlanResult {
  const shards = wholeNumber(input.shards);
  if (shards === undefined) return { ok: false, error: "shards must be a whole number" };
  const repeatEach = input.repeatEach.trim() === "" ? 1 : wholeNumber(input.repeatEach);
  if (repeatEach === undefined) return { ok: false, error: "repeatEach must be a whole number" };

  const events: ShardEvent[] = [];
  for (let shard = 1; shard <= Math.max(shards, 1); shard++) {
    const parsed = parseShardEvent({ runId: input.runId, shard, shards, repeatEach });
    if (!parsed.ok) return { ok: false, error: parsed.error };
    events.push(parsed.event);
  }
  return { ok: true, events };
}
