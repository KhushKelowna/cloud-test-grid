# cloud-test-grid

Runs the [Flaky Test Radar](https://github.com/KhushKelowna/flaky-test-radar) Playwright suite from
[flaky-test-radar-e2e](https://github.com/KhushKelowna/flaky-test-radar-e2e) in parallel on AWS
Lambda, written with Claude Code. Infrastructure is AWS CDK, GitHub Actions reaches AWS only through
OIDC, and every run records what it would cost. There is no AWS account: the project costs $0, runs
use the Lambda emulator on GitHub Actions, and the AWS code is synthesized and tested but never
deployed. Never ask for, create or use an AWS account without the owner's approval.

## Source of truth

- `docs/requirements.md` holds this repo's requirements (`REQ-INFRA`, `REQ-RUN`, `REQ-COST`,
  `REQ-SEC`, `REQ-CI`). Update it first when behaviour changes, and reference the IDs in test
  names, e.g. `it("REQ-COST-003: expires shard reports after 14 days")`.
- The suite's rules live in flaky-test-radar-e2e, the radar's (`REQ-SCORE-…`, `REQ-INGEST-…`) in
  its `specs/`. Never re-define them here.

## Infrastructure rules

- Every AWS resource is defined in `src/infra/` and covered by a test in `src/infra/*.test.ts`
  that checks the synthesized template. Never create resources by hand.
- Resource names come from `src/infra/names.ts` (REQ-INFRA-003). The deploy role in
  `src/infra/bootstrap-stack.ts` is limited to those names: a new resource the workflows touch
  needs a new, narrow statement there, then `npm run bootstrap:template`, and the owner must
  update the stack in the console. Say so in the PR.
- Nothing that bills by the hour: no VPC, NAT gateway, EC2, load balancer, RDS or Fargate
  (REQ-INFRA-005). Everything is removed with its stack (REQ-INFRA-004).
- Every log group has a retention, every bucket a lifecycle, every image repository a limit.

## Cost and safety

- Stay inside the always-free allowances (Lambda 400,000 GB-seconds and 1M requests a month,
  DynamoDB 25 RCU/WCU). Explain any change to the expected cost in the PR.
- No AWS access keys anywhere (REQ-SEC-004). Pull requests never get AWS credentials; only
  workflows on `main` deploy or run (REQ-SEC-006).
- The grid only runs tests that read the live app. Never send a seeding test to the live radar.
- Never use a paid API or an Anthropic API key.

## Stack

- TypeScript (strict, ES modules, `tsx`), AWS CDK v2 (`aws-cdk-lib`, `constructs`, `aws-cdk`
  CLI), Vitest, ESLint. Later milestones add `@aws-sdk/client-lambda`, `client-s3`,
  `client-dynamodb` and `aws-lambda-ric`, approved by the owner. Node 22+.
- Pure logic (shard planning, cost maths, report merging) goes in `src/lib/` with no network or
  AWS access, and every exported function there gets unit tests, written first. Scripts in
  `scripts/` do the I/O and stay thin.
- No `any`. Validate external input (CLI arguments, Lambda events, AWS responses) at the boundary.

## Commands

- `npm run lint` / `npm run typecheck` / `npm test` / `npm run synth` / `npm run bootstrap:check`
- `npm run build:runner` compiles the Lambda handler to `dist/`; `runner/Dockerfile` builds the
  image with the suite checked out in `./suite` at the commit in `suite.json` (README, "Run a shard
  locally"). Moving the suite pin means updating `suite.json`, including its Playwright version.
- `npm run check:shard -- <file>` checks a shard result (CI and the Deploy workflow use it).
- `npm run bootstrap:template` rewrites `bootstrap/github-oidc.json` after changing the bootstrap stack.
- The CDK CLI's notices and telemetry are off (`cdk.json`).
- Run all of them before every commit. CI runs all of them. Never merge with CI red or running.

## Git workflow

- One milestone per branch (`milestone-N/<topic>`) and PR. Small Conventional Commits
  (`feat:`, `fix:`, `test:`, `docs:`, `chore:`, `ci:`). Keep the `Co-Authored-By: Claude` trailer.
- PR descriptions list the requirement IDs covered, how the change was verified, and any step
  the owner must take in AWS.

## Where Claude should ask instead of guessing

- New dependencies beyond the stack above.
- Anything that could cost money, or a change to a budget, alarm threshold or free-allowance limit.
- Widening the deploy role, or anything that writes to the radar or GitHub beyond the planned upload.
- Anything that would put real company data in this repo. Everything here is synthetic or public.
