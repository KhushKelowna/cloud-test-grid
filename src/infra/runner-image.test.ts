import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string): string => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

describe("Runner image", () => {
  it("REQ-RUN-001: the Dockerfile's default Playwright version is the pinned suite's", () => {
    const suite = JSON.parse(read("suite.json")) as { playwright: string; commit: string };
    expect(read("runner/Dockerfile")).toContain(`ARG PLAYWRIGHT_VERSION=${suite.playwright}`);
    expect(suite.commit).toMatch(/^[0-9a-f]{40}$/);
  });

  it("REQ-RUN-001: the image starts the Lambda runtime client with the built handler", () => {
    const dockerfile = read("runner/Dockerfile");
    expect(dockerfile).toContain('CMD ["dist/runner/handler.handler"]');
    expect(dockerfile).toContain("aws-lambda-ric/index.mjs");
  });

  it("REQ-RUN-004, REQ-RUN-009: the grid config drops the seeding setup and retries", () => {
    const config = read("runner/grid.config.ts");
    expect(config).toContain("globalSetup: undefined");
    expect(config).toContain("retries: 0");
    expect(config).toContain('outputDir: "/tmp/test-results"');
  });
});
