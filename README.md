# cloud-test-grid

Runs the [Flaky Test Radar](https://github.com/KhushKelowna/flaky-test-radar) Playwright suite in
parallel on AWS Lambda, with infrastructure as code (AWS CDK), GitHub OIDC instead of stored AWS
keys, and cost tracking that keeps the bill at $0 inside the AWS Free Tier. Written with Claude Code.

Status: milestone 1 of 5 (infrastructure as code and its tests). Nothing is deployed yet.

## How a run will work

1. A GitHub Actions workflow on `main` signs in to AWS with a short-lived OIDC token.
2. It invokes up to 10 Lambda functions at once. Each runs one Playwright shard of
   [flaky-test-radar-e2e](https://github.com/KhushKelowna/flaky-test-radar-e2e)'s read-only tests
   against the live radar and writes its blob report to S3.
3. The workflow merges the reports, uploads them to the radar, and records each shard's billed
   time in a DynamoDB ledger.

## What is in AWS

| Stack | Resources | Free allowance used |
| --- | --- | --- |
| `GridStorage` | ECR repo (keeps 1 image), S3 bucket (reports expire in 14 days), DynamoDB ledger (2 RCU/2 WCU), 2 CloudWatch alarms | DynamoDB and alarms always free; a few cents of storage from credits |
| `GridRunner` | Lambda function, 3008 MB, 15-minute timeout, 7-day logs | Lambda: 400,000 GB-seconds a month always free |
| Bootstrap (console, once) | GitHub OIDC provider, deploy role, alert topic, $0.01 and $1 budgets | Free |

No VPC, NAT gateway, EC2, load balancer, RDS or Fargate: a test fails if one appears.

## Infrastructure is tested like product code

`npm test` synthesizes every stack and checks the CloudFormation it would deploy: log retention,
image and report expiry, DynamoDB capacity inside the free allowance, public access blocked,
alarms wired to email, the deploy role trusted only by this repo's `main` branch, and no IAM
policy that allows every action. Requirements are in [`docs/requirements.md`](docs/requirements.md).

## Setup (owner)

1. Sign up for AWS on the **Free plan** (it can't be charged), turn on MFA for the root user and
   create no access keys.
2. In the CloudFormation console, create a stack from
   [`bootstrap/github-oidc.json`](bootstrap/github-oidc.json) with your email as `AlertEmail`.
   Confirm the subscription email from AWS.
3. Copy the stack's `DeployRoleArn` output into the repository variable `AWS_ROLE_ARN`.
4. In AWS CloudShell, run `npx aws-cdk bootstrap` once.

## Commands

```sh
npm ci
npm run lint && npm run typecheck && npm test
npm run synth              # synthesize both grid stacks, no AWS credentials needed
npm run bootstrap:check    # the committed bootstrap template matches the code
```
