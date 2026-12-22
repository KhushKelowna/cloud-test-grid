import { spawn } from "node:child_process";
import { mkdir, readFile, rm } from "node:fs/promises";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { parseShardEvent, playwrightArgs, reportKey } from "../lib/shard-event.ts";
import { type ShardResult, shardResult } from "../lib/shard-result.ts";

/**
 * The Lambda handler: runs one Playwright shard (REQ-RUN-003, REQ-RUN-004) and returns its
 * result (REQ-RUN-010). Thin I/O around the pure logic in src/lib.
 */

const SUITE_DIR = process.env.SUITE_DIR ?? "/var/task/suite";
const REPORT_DIR = "/tmp/report"; // REQ-RUN-009: /tmp is the only writable path in Lambda.
const BLOB_FILE = `${REPORT_DIR}/shard.zip`;
const JSON_FILE = `${REPORT_DIR}/results.json`;

export interface Deps {
  runPlaywright: (args: string[]) => Promise<number>;
  readText: (path: string) => Promise<string | undefined>;
  readBytes: (path: string) => Promise<Uint8Array | undefined>;
  upload: (bucket: string, key: string, body: Uint8Array) => Promise<void>;
  bucket: string | undefined;
}

function runPlaywright(args: string[]): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(`${SUITE_DIR}/node_modules/.bin/playwright`, args, {
      cwd: SUITE_DIR,
      stdio: "inherit",
      env: {
        ...process.env,
        // REQ-RUN-004: the suite's seeding setup only runs with this set.
        RADAR_REGISTER_CMD: "",
        HOME: "/tmp",
        XDG_CACHE_HOME: "/tmp/.cache",
        npm_config_cache: "/tmp/.npm",
        PLAYWRIGHT_BLOB_OUTPUT_FILE: BLOB_FILE,
        PLAYWRIGHT_JSON_OUTPUT_FILE: JSON_FILE,
      },
    });
    child.on("error", reject);
    child.on("close", (code) => resolve(code ?? 1));
  });
}

async function readOrUndefined<T>(read: () => Promise<T>): Promise<T | undefined> {
  try {
    return await read();
  } catch {
    return undefined;
  }
}

const s3 = new S3Client({});

const defaultDeps: Deps = {
  runPlaywright,
  readText: (path) => readOrUndefined(() => readFile(path, "utf8")),
  readBytes: (path) => readOrUndefined(() => readFile(path)),
  upload: async (bucket, key, body) => {
    await s3.send(
      new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: "application/zip" }),
    );
  },
  bucket: process.env.REPORT_BUCKET || undefined,
};

function parseJson(text: string | undefined): unknown {
  if (text === undefined) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

export async function runShard(input: unknown, deps: Deps = defaultDeps): Promise<ShardResult> {
  const parsed = parseShardEvent(input);
  if (!parsed.ok) {
    throw new Error(`Invalid shard event: ${parsed.error}`);
  }
  const event = parsed.event;
  await rm(REPORT_DIR, { recursive: true, force: true });
  await mkdir(REPORT_DIR, { recursive: true });

  const exitCode = await deps.runPlaywright(playwrightArgs(event, "grid.config.ts"));
  console.log(`Playwright exited with ${exitCode}`);

  const report = parseJson(await deps.readText(JSON_FILE));
  let key: string | null = null;
  const blob = await deps.readBytes(BLOB_FILE);
  if (deps.bucket && blob) {
    key = reportKey(event);
    await deps.upload(deps.bucket, key, blob);
  }
  const result = shardResult(event, report, key);
  console.log(JSON.stringify(result));
  return result;
}

export const handler = (event: unknown): Promise<ShardResult> => runShard(event);
