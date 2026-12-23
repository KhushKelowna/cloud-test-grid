# cloud-test-grid

Runs the [Flaky Test Radar](https://github.com/KhushKelowna/flaky-test-radar) Playwright suite in
parallel on AWS Lambda, with infrastructure as code (AWS CDK), GitHub OIDC instead of stored AWS
keys, and cost tracking. Written with Claude Code.

> **It has not run in real AWS.** The project costs $0: runs happen in AWS's Lambda runtime
> interface emulator on GitHub Actions, sandboxed like Lambda. The AWS infrastructure is written,
> synthesized and tested, and the Deploy workflow is ready, but no AWS account is connected.

Status: complete (5 milestones). The `Grid run` workflow runs the suite as up to 10 parallel
shards, each in the Lambda emulator in its own GitHub Actions job, merges the reports, sends them
to Flaky Test Radar, and shows what the run would have cost on AWS. A weekly flake hunt repeats
every test 10 times. The [case study](docs/case-study.md) covers the design, the $0 scope change,
and where Claude got it wrong.

## Run the grid

Actions tab, **Grid run**, **Run workflow**: pick 1 to 10 shards and how often to repeat each test.
It also runs nightly with 4 shards, and every Sunday as a flake hunt that runs each test 10 times
on the same pinned commit (REQ-RUN-007). Each shard job builds the runner image and runs one shard of
the read-only smoke tests against the live radar in the AWS Lambda runtime interface emulator,
sandboxed like Lambda. The last job merges the blob reports, writes a summary (tests, time on one
runner, time on the grid, speed-up) and uploads the merged report to the radar project
`cloud-test-grid`, with the suite's pinned commit as the commit, so repeated runs give the radar's
flaky score real reruns to work with.

## What a run would cost on AWS

The emulator prints the same `REPORT` line as Lambda (`Billed Duration`, `Memory Size`), so every
run's summary prices its shards at ca-central-1 on-demand rates from the AWS price list
(USD 0.0000166667 per GB-second, USD 0.20 per million requests). It shows two numbers: what the run
would cost on AWS, and what it would cost after Lambda's always-free 400,000 GB-seconds and
1,000,000 requests a month. A 4-shard smoke run is about 30 GB-seconds, roughly USD 0.0005 before
the free allowance and $0 after it.

Each run saves its cost as a `run-cost` artifact (kept 90 days), which is the ledger. Before a run
starts, the plan job adds up this month's ledger, adds the run's worst case (shards x 3008 MB x 15
minutes) and refuses to start if that could pass 80% of the free allowance (320,000 GB-seconds).

## How a run would work in AWS (designed, not deployed)

1. A GitHub Actions workflow on `main` signs in to AWS with a short-lived OIDC token.
2. It invokes up to 10 Lambda functions at once. Each runs one Playwright shard of
   [flaky-test-radar-e2e](https://github.com/KhushKelowna/flaky-test-radar-e2e)'s read-only tests
   against the live radar and writes its blob report to S3.
3. The workflow merges the reports, uploads them to the radar, and records each shard's billed
   time in a DynamoDB ledger.

## What is in AWS

| Stack | Resources | Free allowance used |
| --- | --- | --- |
| `GridStorage` | ECR repo (keeps 1 image), S3 bucket (reports expire in 14 days), DynamoDB ledger (2 RCU/2 WCU), 2 CloudWatch alarms | DynamoDB and alarms always free; image storage ~$0.11/month, reports < $0.01 |
| `GridRunner` | Lambda function, 3008 MB, 15-minute timeout, 7-day logs | Lambda: 400,000 GB-seconds a month always free |
| Bootstrap (console, once) | GitHub OIDC provider, deploy role, alert topic, $0.01 and $1 budgets | Free |

**If deployed:** about USD $0.12 a month plus sales tax on a Paid-plan account. The only billed
item that matters is the runner image in ECR (about 1.1 GB at $0.10 per GB-month; ECR keeps only
the newest image). Because that is above $0.01, the zero-spend budget would email once a month;
the $1 budget is the real alarm. Today nothing is deployed and the cost is $0.

No VPC, NAT gateway, EC2, load balancer, RDS or Fargate: a test fails if one appears.

## Infrastructure is tested like product code

`npm test` synthesizes every stack and checks the CloudFormation it would deploy: log retention,
image and report expiry, DynamoDB capacity inside the free allowance, public access blocked,
alarms wired to email, the deploy role trusted only by this repo's `main` branch, and no IAM
policy that allows every action. Requirements are in [`docs/requirements.md`](docs/requirements.md).

## Deploying to AWS (not done)

These are the steps a deploy would need. They have not been carried out.

Do all of this in the **Canada (Central), ca-central-1** region.

1. Sign up for AWS with the classic sign-up (`Sign up for AWS (advanced)`, which has a root user).
   Choose the Free plan if AWS offers it; otherwise the Paid plan, whose expected cost is above.
   Turn on MFA for the root user and create no access keys.
2. In the CloudFormation console, create a stack from
   [`bootstrap/github-oidc.json`](bootstrap/github-oidc.json), named for example
   `cloud-test-grid-bootstrap` (any name works), with your email as `AlertEmail`. Confirm the
   subscription email from AWS.
3. Copy the stack's `DeployRoleArn` output into the repository variable `AWS_ROLE_ARN`
   (Settings, Secrets and variables, Actions, Variables).
4. In AWS CloudShell, run CDK's bootstrap once. CloudShell has no `cdk.json`, so name the account
   and region:

   ```sh
   npx --yes aws-cdk@2.1151.0 bootstrap \
     aws://$(aws sts get-caller-identity --query Account --output text)/ca-central-1
   ```

5. Run the `Deploy` workflow (Actions tab). Until `AWS_ROLE_ARN` exists it does nothing.

## Run a shard locally

```sh
git clone https://github.com/KhushKelowna/flaky-test-radar-e2e suite
git -C suite checkout "$(jq -r .commit suite.json)"
npm run build:runner
docker build -f runner/Dockerfile -t cloud-test-grid-runner .
# Lambda's runtime interface emulator, sandboxed like Lambda:
curl -sSfLo aws-lambda-rie https://github.com/aws/aws-lambda-runtime-interface-emulator/releases/latest/download/aws-lambda-rie && chmod +x aws-lambda-rie
docker run --rm -p 9000:8080 --read-only --tmpfs /tmp:rw,exec --shm-size=64m --user 993:990 \
  -v "$PWD/aws-lambda-rie:/aws-lambda-rie:ro" --entrypoint /aws-lambda-rie cloud-test-grid-runner \
  node /var/task/node_modules/aws-lambda-ric/index.mjs dist/runner/handler.handler
curl -XPOST localhost:9000/2015-03-31/functions/function/invocations \
  -d '{"runId":"local-1","shard":1,"shards":1}'
```

## Commands

```sh
npm ci
npm run lint && npm run typecheck && npm test
npm run synth              # synthesize both grid stacks, no AWS credentials needed
npm run bootstrap:check    # the committed bootstrap template matches the code
npm run check:allowance -- <ledger dir> <shards>   # the free allowance guard (REQ-COST-009)
```
