import { readFileSync, writeFileSync } from "node:fs";
import { renderBootstrapTemplate } from "../src/infra/bootstrap-template.ts";

// REQ-SEC-001: write bootstrap/github-oidc.json, or with --check fail if it is out of date.
const path = new URL("../bootstrap/github-oidc.json", import.meta.url);
const expected = renderBootstrapTemplate();

if (process.argv.includes("--check")) {
  let actual = "";
  try {
    actual = readFileSync(path, "utf8");
  } catch {
    // Missing file: reported below.
  }
  if (actual !== expected) {
    console.error(
      "bootstrap/github-oidc.json is out of date. Run `npm run bootstrap:template` and commit it.",
    );
    process.exit(1);
  }
  console.log("bootstrap/github-oidc.json is up to date.");
} else {
  writeFileSync(path, expected);
  console.log("Wrote bootstrap/github-oidc.json");
}
