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
  teardown (REQ-COST-007) leaves nothing behind.
- **REQ-INFRA-005:** The grid uses no VPC, NAT gateway, EC2 instance, load balancer, RDS database
  or Fargate task. A synthesized template that contains one of these fails the tests.
- **REQ-INFRA-006:** `npm run synth` synthesizes both stacks without AWS credentials, and CI runs
  it on every pull request.

## Runner (`REQ-RUN`)

- **REQ-RUN-001:** The runner is a Lambda function packaged as a container image: the official
  Playwright image at the version flaky-test-radar-e2e pins, plus the Lambda runtime interface
  client, plus flaky-test-radar-e2e at the commit in `suite.json`. (Milestone 2.)
- **REQ-RUN-002:** The function has 3008 MB of memory (the most a new account allows), a
  15-minute timeout and x86_64 architecture. It writes its log to a log group kept for 7 days.
- **REQ-RUN-003:** One invocation runs one shard, `playwright test --shard=<i>/<n>`, with the
  `chromium` project and an optional `--repeat-each`, against `BASE_URL`. It writes its blob
  report to `s3://<bucket>/runs/<run id>/shard-<i>.zip` and returns the shard's test counts and
  duration. (Milestone 2.)
- **REQ-RUN-004:** The grid runs only tests that read the live app: tests that seed data stay in
  flaky-test-radar-e2e's local regression job. (Milestone 2.)
- **REQ-RUN-005:** A run has at most 10 shards, which is the concurrency AWS gives a new account.
  The planner refuses more. (Milestone 3.)
- **REQ-RUN-006:** The run workflow merges the shard reports with `playwright merge-reports`,
  uploads the merged result to the radar project `cloud-test-grid`, and writes a job summary with
  tests, wall-clock time, speed-up against the sum of shard times, and cost. (Milestone 3.)
- **REQ-RUN-007:** A weekly flake hunt reruns the suite on one commit with `--repeat-each`, so
  the radar can score its tests (REQ-SCORE). (Milestone 5.)
- **REQ-RUN-008:** Lambda never retries a shard on its own. A failed shard is reported as failed,
  so a retry can't hide a flaky test or double the cost.

## Cost (`REQ-COST`)

- **REQ-COST-001:** The expected cash cost is $0 a month. Everything the grid uses is either
  inside a free allowance or a few cents of storage covered by Free Tier credits.
- **REQ-COST-002:** The runner image repository keeps only the newest image. Older images expire.
- **REQ-COST-003:** Shard reports in the bucket expire after 14 days.
- **REQ-COST-004:** Every log group keeps logs for 7 days.
- **REQ-COST-005:** The run ledger uses provisioned capacity inside the DynamoDB free allowance
  (at most 25 read and 25 write capacity units in total).
- **REQ-COST-006:** The bootstrap stack creates two monthly cost budgets that email the owner: a
  zero-spend budget that alerts on any actual charge, and a $1 budget that alerts at 50% and 100%
  of forecast spend.
- **REQ-COST-007:** A `Teardown` workflow empties the bucket and repository and deletes both
  stacks. `npm run teardown:check` lists anything billable left in the account and fails if it
  finds something. (Milestone 4.)
- **REQ-COST-008:** Each shard's billed duration and memory go into the run ledger. A run's cost
  is the sum over its shards of GB-seconds times the on-demand price, shown both as "would cost"
  and as the amount after the free allowance. (Milestone 4.)
- **REQ-COST-009:** Before a run starts, the workflow adds the run's worst case (shards x memory
  x timeout) to this month's GB-seconds from the ledger, and refuses to start if the total would
  pass 80% of the Lambda free allowance (320,000 of 400,000 GB-seconds). (Milestone 4.)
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

## Continuous integration (`REQ-CI`)

- **REQ-CI-001:** CI runs lint, type check, unit tests, `npm run synth` and
  `npm run bootstrap:check` on every pull request and on `main`.
