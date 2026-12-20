import {
  Duration,
  RemovalPolicy,
  Stack,
  type StackProps,
  aws_ecr as ecr,
  aws_lambda as lambda,
  aws_logs as logs,
  aws_s3 as s3,
} from "aws-cdk-lib";
import type { Construct } from "constructs";
import {
  RUNNER_MEMORY_MB,
  RUNNER_TIMEOUT_MINUTES,
  names,
} from "./names.ts";

export interface GridRunnerStackProps extends StackProps {
  /** The image tag the runner is created from, pushed by the deploy workflow. */
  imageTag: string;
}

/**
 * REQ-INFRA-002, REQ-RUN-002: the runner function. It can only be created once
 * the deploy workflow has pushed an image to the repository. It finds the
 * repository and bucket by name (REQ-INFRA-003), not by cross-stack export, so
 * either stack can be replaced on its own.
 */
export class GridRunnerStack extends Stack {
  readonly runner: lambda.DockerImageFunction;

  constructor(scope: Construct, id: string, props: GridRunnerStackProps) {
    super(scope, id, props);

    const repository = ecr.Repository.fromRepositoryName(this, "RunnerRepository", names.repository);
    const bucket = s3.Bucket.fromBucketName(
      this,
      "ReportBucket",
      names.bucket(this.account, this.region),
    );

    // REQ-COST-004
    const logGroup = new logs.LogGroup(this, "RunnerLogs", {
      logGroupName: `/aws/lambda/${names.function}`,
      retention: logs.RetentionDays.ONE_WEEK, // LOG_RETENTION_DAYS
      removalPolicy: RemovalPolicy.DESTROY,
    });

    this.runner = new lambda.DockerImageFunction(this, "Runner", {
      functionName: names.function,
      description: "Runs one Playwright shard of the flaky-test-radar-e2e suite.",
      code: lambda.DockerImageCode.fromEcr(repository, {
        tagOrDigest: props.imageTag,
      }),
      architecture: lambda.Architecture.X86_64,
      memorySize: RUNNER_MEMORY_MB,
      timeout: Duration.minutes(RUNNER_TIMEOUT_MINUTES),
      retryAttempts: 0,
      logGroup,
      environment: {
        REPORT_BUCKET: bucket.bucketName,
      },
    });

    // The runner only writes shard reports.
    bucket.grantPut(this.runner, "runs/*");
  }
}
