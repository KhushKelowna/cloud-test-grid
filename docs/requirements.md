# Requirements

What this repo must do. Every requirement has an ID such as `REQ-COST-003`, and tests reference
these IDs in their names.

The systems this grid runs and reports to have their own rules, which are never re-defined here.
The test cases and their tests live in
[flaky-test-radar-e2e](https://github.com/KhushKelowna/flaky-test-radar-e2e) (`REQ-CASE-…`), and
Flaky Test Radar's ingest API and flaky score (`REQ-INGEST-…`, `REQ-SCORE-…`) live in its
[`specs/`](https://github.com/KhushKelowna/flaky-test-radar/tree/main/specs).

**Free allowance** below means AWS's always-free monthly allowance for a service, as published on
the [AWS Free Tier](https://aws.amazon.com/free/) pages. Prices are US dollars, on-demand, for
the region the grid runs in.

## Infrastructure (`REQ-INFRA`)

- **REQ-INFRA-001:** All AWS resources are defined in AWS CDK (TypeScript) in `src/infra/`. Nothing
  is created by hand in the console except the one-time bootstrap stack (REQ-SEC-001) and
  `cdk bootstrap`.
- **REQ-INFRA-002:** The app has two stacks. `GridStorage` holds the runner image repository
  (ECR), the report bucket (S3), the run ledger (DynamoDB) and the alarms. `GridRunner` holds the
  runner Lambda function, which needs an image in the repository before it can be created.
- **REQ-INFRA-003:** Resources have fixed names that start with `cloud-test-grid`, so the deploy
  role (REQ-SEC-002) can be limited to them by name: the repository `cloud-test-grid-runner`, the
  bucket `cloud-test-grid-reports-<account>-<region>`, the table `cloud-test-grid-ledger` and the
  function `cloud-test-grid-runner`.
- **REQ-INFRA-004:** Every resource is removed when its stack is deleted (no `RETAIN`), so
  deleting the stacks leaves nothing behind.
- **REQ-INFRA-005:** The grid uses no VPC, NAT gateway, EC2 instance, load balancer, RDS database
  or Fargate task. A synthesized template that contains one of these fails the tests.
- **REQ-INFRA-006:** `npm run synth` synthesizes both stacks without AWS credentials, and CI runs
  it on every pull request.

## Runner (`REQ-RUN`)

- **REQ-RUN-001:** The runner is a Lambda function packaged as a container image
  (`runner/Dockerfile`): the official Playwright image at the version flaky-test-radar-e2e pins,
  plus the AWS Lambda runtime interface client, plus flaky-test-radar-e2e at the commit in
  `suite.json`. The image's Playwright tag must match the suite's `@playwright/test` version.
- **REQ-RUN-002:** The function has 3008 MB of memory (the most a new account allows), a
  15-minute timeout and x86_64 architecture. It writes its log to a log group kept for 7 days.
- **REQ-RUN-003:** One invocation runs one shard. Its event is
  `{ "runId": string, "shard": number, "shards": number, "repeatEach"?: number }`. `runId` is 1 to
  64 letters, digits or dashes; `shard` is from 1 to `shards`; `shards` is from 1 to 10;
  `repeatEach` is from 1 to 20 (default 1). Any other event is refused before Playwright starts.
- **REQ-RUN-004:** The grid runs only tests that read the live app: the `chromium` project with
  `--grep @smoke`, and never with `RADAR_REGISTER_CMD` set, so the suite's seeding setup does
  nothing. Tests that seed data stay in flaky-test-radar-e2e's local regression job.
- **REQ-RUN-009:** The runner adds a Playwright config (`runner/grid.config.ts`) on top of the
  suite's: one worker, no retries, Chromium flags that work in the Lambda sandbox (no sandbox, no
  `/dev/shm`, no GPU; not `--single-process`, which closes the browser after the first test), output under `/tmp` (the only writable path), and a blob report plus a JSON report.
  It never changes which tests run or what they expect.
- **REQ-RUN-010:** The runner returns
  `{ runId, shard, shards, status, passed, failed, flaky, skipped, durationMs, reportKey }`.
  `status` is `passed` when no test failed, `failed` when one did, and `error` when Playwright did
  not produce a report, or its report lists an error outside any test (for example a test file that
  does not load, or no test found), because then tests that should have run did not. With `REPORT_BUCKET` set it uploads the blob report to
  `runs/<runId>/shard-<shard>-of-<shards>.zip` in that bucket; without it (local runs),
  `reportKey` is `null`.
- **REQ-RUN-005:** A run has 1 to 10 shards (10 is the concurrency AWS gives a new account) and a
  `repeatEach` from 1 to 20. The planner (`npm run plan`) turns them into one shard event per shard,
  each with the same run ID `gh-<workflow run id>-<attempt>`, and refuses anything else.
- **REQ-RUN-006:** The `Grid run` workflow (by hand, and nightly with 4 shards) runs each shard in
  its own GitHub Actions job, in the runner image under the Lambda emulator with the same sandbox as
  REQ-CI-002, all at once. A final job collects every shard's result and blob report, merges the
  reports with `playwright merge-reports`, uploads the merged JSON to the radar project
  `cloud-test-grid` (REQ-RUN-012), and writes a job summary (REQ-RUN-011).
- **REQ-RUN-011:** The run summary lists each shard's status, test counts and duration, and the
  run's totals: passed, failed, flaky and skipped tests, the sum of shard durations (one runner's
  time), the longest shard (the grid's time) and the speed-up (sum divided by longest). A shard
  with no result, or with status `error`, makes the run fail; failed tests are reported but do
  not fail the run, so a flaky test shows up on the radar instead of hiding a run.
- **REQ-RUN-012:** The upload names the suite commit from `suite.json` as the commit and `main` as
  the branch, so every run of the same suite pin counts as a rerun of one commit for the radar's
  flaky score (REQ-SCORE). It only happens when the `CLOUD_RADAR_TOKEN` secret is set.
- **REQ-RUN-007:** A weekly flake hunt (Sundays, 08:23 UTC) runs the `Grid run` workflow with 4
  shards and `--repeat-each 10`, on the suite's pinned commit, so the radar has many runs of each
  test on one commit to score (its rules live in the radar's `specs/`). Other runs repeat each test
  once unless the person starting the run picks more.
- **REQ-RUN-008:** Neither Lambda nor the AWS CLI retries a shard on its own (the workflows invoke
  with `AWS_MAX_ATTEMPTS=1`). A failed shard is reported as failed,
  so a retry can't hide a flaky test or double the cost.

## Cost (`REQ-COST`)

- **REQ-COST-001:** The project costs $0. There is no AWS account: grid runs use the AWS Lambda
  runtime interface emulator on GitHub's free runners for public repos, and the AWS infrastructure
  is synthesized and tested but not deployed. If it is ever deployed, the expected bill is about
  USD $0.12 a month plus tax on a Paid-plan account (the runner image in ECR, about 1.1 GB at
  $0.10 per GB-month); everything else fits AWS's always-free allowances. Deploying needs the
  owner's approval first.
- **REQ-COST-002:** The runner image repository keeps only the newest image. Older images expire.
- **REQ-COST-003:** Shard reports in the bucket expire after 14 days.
- **REQ-COST-004:** Every log group keeps logs for 7 days.
- **REQ-COST-005:** The run ledger uses provisioned capacity inside the DynamoDB free allowance
  (at most 25 read and 25 write capacity units in total).
- **REQ-COST-006:** The bootstrap stack creates two monthly cost budgets that email the owner: a
  zero-spend budget that alerts on any actual charge, and a $1 budget that alerts at 50% and 100%
  of forecast spend.
- **REQ-COST-007:** Not built: there is no AWS account to tear down. If the stacks are ever
  deployed, deleting them removes everything they create (REQ-INFRA-004).
- **REQ-COST-008:** Each shard's billed duration and memory come from the Lambda `REPORT` line
  (the emulator prints the same line Lambda does). A run's "would cost on AWS" is its GB-seconds
  times the on-demand price plus its requests times the request price, using the ca-central-1
  prices from the AWS price list (USD 0.0000166667 per GB-second, USD 0.20 per million
  requests). The amount after the free allowance counts only the part of this run that goes past
  this month's 400,000 GB-seconds and 1,000,000 requests. The run summary shows both, and the run
  saves them as a `run-cost` artifact, kept 90 days: that is the ledger in the emulator (the
  DynamoDB table is its AWS design). A shard with no `REPORT` line is listed as a problem.
- **REQ-COST-009:** Before a run starts, the workflow adds up this month's GB-seconds and requests
  from the ledger (runs that started this month, UTC), adds the run's worst case (shards x memory
  x timeout), and refuses to start if the total would pass 80% of the Lambda free allowance
  (320,000 of 400,000 GB-seconds).
- **REQ-COST-010:** Alarms email the owner when the runner reports any error in a day, or more
  than 500 invocations in a day (a runaway loop).

## Security (`REQ-SEC`)

- **REQ-SEC-001:** `bootstrap/github-oidc.json` is a CloudFormation template the owner deploys
  once from the console. It creates the GitHub Actions OIDC provider, the deploy role, the alert
  topic with the owner's email, and the budgets (REQ-COST-006). It is generated from
  `src/infra/bootstrap-stack.ts` by `npm run bootstrap:template`, and CI fails if the committed
  file is out of date.
- **REQ-SEC-002:** Only workflows on the `main` branch of `KhushKelowna/cloud-test-grid` can
  assume the deploy role. Its sessions last at most one hour. It may assume the CDK bootstrap
  roles, invoke the runner, read and write the report bucket, use the ledger table and push to the
  runner image repository, each limited to the names in REQ-INFRA-003. The only action allowed on
  every resource (`*`) is `ecr:GetAuthorizationToken`, which AWS cannot limit.
- **REQ-SEC-003:** No IAM policy in any stack allows every action (`*` or `service:*`).
- **REQ-SEC-004:** No AWS access key is created or stored anywhere. GitHub holds only the deploy
  role's ARN, as the repository variable `AWS_ROLE_ARN`.
- **REQ-SEC-005:** The report bucket blocks public access and refuses requests that do not use
  TLS.
- **REQ-SEC-006:** Pull requests never get AWS credentials. Only workflows on `main` deploy or run.
  The deploy workflow does nothing until the `AWS_ROLE_ARN` repository variable exists.

## Continuous integration (`REQ-CI`)

- **REQ-CI-001:** CI runs lint, type check, unit tests, `npm run synth` and
  `npm run bootstrap:check` on every pull request and on `main`.
- **REQ-CI-002:** CI builds the runner image and invokes it through the Lambda runtime interface
  emulator with a read-only root file system, a writable `/tmp`, a small `/dev/shm` and a non-root
  user, like Lambda. It runs one real shard against the live app and fails unless the result
  matches REQ-RUN-010 with at least one test passed and none failed, and the shard wrote a blob
  report. No AWS account is involved.
- **REQ-CI-003:** The `Deploy` workflow (on `main`, or by hand) deploys `GridStorage`, pushes the
  runner image tagged `<grid commit>-<suite commit>`, deploys `GridRunner` with that tag, and
  invokes one shard in AWS as a check.
