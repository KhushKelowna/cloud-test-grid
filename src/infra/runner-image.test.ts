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

describe("Deploy workflow", () => {
  it("REQ-RUN-008: invokes the runner without AWS CLI retries", () => {
    const workflow = read(".github/workflows/deploy.yml");
    const invoke = workflow.slice(workflow.indexOf("Run one shard in AWS"));
    expect(invoke).toContain('AWS_MAX_ATTEMPTS: "1"');
    expect(invoke).toContain("aws lambda invoke");
  });

  it("REQ-SEC-006: deploys only on main and only once AWS_ROLE_ARN is set", () => {
    expect(read(".github/workflows/deploy.yml")).toContain(
      "if: vars.AWS_ROLE_ARN != '' && github.ref == 'refs/heads/main'",
    );
  });
});

describe("Grid run workflow", () => {
  const workflow = read(".github/workflows/grid.yml");

  it("REQ-RUN-006: runs every shard in the emulator action, in parallel jobs", () => {
    expect(workflow).toContain("uses: ./.github/actions/emulated-shard");
    expect(workflow).toContain("fail-fast: false");
    expect(workflow).toContain("matrix: ${{ fromJSON(needs.plan.outputs.matrix) }}");
  });

  it("REQ-RUN-007: a weekly flake hunt repeats each test 10 times, other runs once", () => {
    expect(workflow).toContain('- cron: "23 8 * * 0"');
    expect(workflow).toContain(
      "GRID_REPEAT_EACH: ${{ inputs.repeat-each || (github.event.schedule == '23 8 * * 0' && '10') || '1' }}",
    );
  });

  it("REQ-RUN-012: uploads with the suite commit on main, only with the token", () => {
    expect(workflow).toContain("commit: ${{ steps.suite.outputs.commit }}");
    expect(workflow).toContain("branch: main");
    expect(workflow).toContain("env.HAS_RADAR_TOKEN == 'true'");
  });

  it("REQ-COST-009: checks the free allowance guard in the plan job, before any shard", () => {
    const plan = workflow.slice(workflow.indexOf("  plan:"), workflow.indexOf("  shard:"));
    expect(plan).toContain("npm run check:allowance -- ledger");
    expect(plan).toContain("-n run-cost");
    expect(workflow.match(/actions: read/g)).toHaveLength(1);
  });

  it("REQ-COST-008: saves the run's cost as the run-cost artifact for 90 days", () => {
    expect(workflow).toContain("npm run summarize -- shards ${{ needs.plan.outputs.shards }} cost/cost.json");
    const upload = workflow.slice(workflow.indexOf("name: run-cost"));
    expect(upload).toMatch(/^name: run-cost\n\s+path: cost\/\n\s+retention-days: 90/);
  });

  it("REQ-COST-001: never uses AWS credentials", () => {
    expect(workflow).not.toContain("id-token");
    expect(workflow).not.toContain("configure-aws-credentials");
  });
});
