# Case study: a cloud test grid, designed for AWS, run for $0

The goal was to run a Playwright suite in parallel on AWS Lambda, with the infrastructure as code,
no stored AWS keys, and a cost on every run. It ended as something narrower and more honest: the
AWS design is complete and tested, and the runs happen in AWS's own Lambda emulator on GitHub
Actions. **None of it has run in real AWS.**

## 1. Treat infrastructure as product code

Every AWS resource lives in [`src/infra/`](../src/infra/) as AWS CDK TypeScript, and every one has
a test on the synthesized CloudFormation template (REQ-INFRA). The tests check what a reviewer
would check by hand:

- nothing that bills by the hour (no VPC, NAT gateway, EC2, load balancer, RDS or Fargate);
- every log group has a retention, the bucket a lifecycle, the image repository a one-image limit;
- the deploy role only works for `main` of this repo, through GitHub OIDC, for one hour, and only
  on resources with the fixed names in [`names.ts`](../src/infra/names.ts);
- the bootstrap template the owner would deploy by hand matches the code (`npm run bootstrap:check`).

A change that adds a NAT gateway or widens the role fails CI before anyone deploys it.

## 2. Plan for cost before writing code

The plan priced the grid against Lambda's always-free allowance (400,000 GB-seconds and 1,000,000
requests a month) before the first commit: 3008 MB shards, up to 10 at once, read-only tests only.
Guardrails were written into the requirements, not added later: zero-spend and $1 budgets, alarms
on any error or more than 500 invocations a day, and a run guard (REQ-COST-009) that refuses to
start a run whose worst case could pass 80% of the free allowance.

## 3. When the account didn't work out, change the scope out loud

AWS did not offer the new account its Free plan, so any deploy could bill a card. The owner chose to close the account and finish at $0. Instead of quietly
dropping AWS, the project:

- kept the CDK stacks, their tests and the Deploy workflow (it skips until an AWS role is set);
- runs every shard in the [AWS Lambda runtime interface emulator](https://github.com/aws/aws-lambda-runtime-interface-emulator),
  sandboxed like Lambda: read-only root file system, a 512 MB writable `/tmp`, a small `/dev/shm`,
  a non-root user and 3008 MB of memory;
- prices each run from the emulator's `REPORT` line at the AWS price list's ca-central-1 rates,
  as "would cost on AWS" and "after the free allowance" (REQ-COST-008);
- says on the first screen of the README that it has not run in real AWS.

## 4. What a run looks like

The `Grid run` workflow plans 1 to 10 shards, runs each in its own job, merges the blob reports
with `playwright merge-reports`, and uploads the merged results to the radar project
`cloud-test-grid`. The 4-shard run on the milestone-4 pull request passed 8 of 8 tests with a
2.5x speed-up over one runner, used 36 GB-seconds and would have cost about USD 0.0006 on AWS, $0
inside the free allowance. A weekly flake hunt repeats each test 10 times on one pinned commit, so the radar can
score the suite's own tests (REQ-RUN-007).

## Where Claude got it wrong

Claude Code wrote this repo. These are the mistakes it made and how they were caught.

- **A CI check that could not fail on a failed test.** The milestone-2 CI job only required one
  passing test (REQ-CI-002). Two of eight tests had been failing since then, and CI stayed green.
  The first multi-shard run made it visible, because one shard went red. The check now fails on
  any failed test.
- **`--single-process` Chromium.** Claude copied a common "Chromium on Lambda" flag set. With
  `--single-process`, Chromium closes when a test's browser context closes, so every browser test
  after the first in a worker failed with "browser has been closed". Dropping the flag fixed it.
- **Reading reports from a tmpfs.** The shard action used `docker cp` to copy the blob report out
  of `/tmp`, which is a tmpfs mount that `docker cp` can't read. Every shard said "No blob report"
  and the merge found nothing. It now reads the file from inside the container, and a missing
  report fails the shard.
- **Small build slips.** The wrong entry path for `aws-lambda-ric`, a missing `xz-utils` for its
  native build, and the CDK CLI calling home for notices and telemetry through a locked-down
  proxy. Each was caught by the first build or CI run.

## What would change with a real AWS account

Set `AWS_ROLE_ARN` after deploying [`bootstrap/github-oidc.json`](../bootstrap/github-oidc.json)
and bootstrapping CDK (see the README), and the Deploy workflow pushes the image and invokes a real
shard. The shard handler, the Playwright config and the cost maths are the same code the emulator
runs. What is untested: Lambda's real cold starts, its concurrency limits, the S3 upload, the
DynamoDB ledger and the alarms.
