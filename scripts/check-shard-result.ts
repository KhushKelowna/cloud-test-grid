import { readFileSync } from "node:fs";
import { checkEmulatedShard } from "../src/lib/shard-result.ts";

// REQ-CI-002: check the result the emulated runner returned. Usage: check-shard-result <file>
const file = process.argv[2];
if (!file) {
  console.error("Usage: npm run check:shard -- <result.json>");
  process.exit(2);
}
const text = readFileSync(file, "utf8");
let result: unknown;
try {
  result = JSON.parse(text);
} catch {
  console.error(`Not JSON: ${text.slice(0, 500)}`);
  process.exit(1);
}
const problems = checkEmulatedShard(result);
console.log(JSON.stringify(result, null, 2));
if (problems.length > 0) {
  console.error(`Shard result problems:\n- ${problems.join("\n- ")}`);
  process.exit(1);
}
console.log("Shard result OK.");
