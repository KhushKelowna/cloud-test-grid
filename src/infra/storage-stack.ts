import {
  Duration,
  RemovalPolicy,
  Stack,
  type StackProps,
  aws_cloudwatch as cloudwatch,
  aws_cloudwatch_actions as cwActions,
  aws_dynamodb as dynamodb,
  aws_ecr as ecr,
  aws_s3 as s3,
  aws_sns as sns,
} from "aws-cdk-lib";
import type { Construct } from "constructs";
import {
  MAX_DAILY_INVOCATIONS,
  REPORT_EXPIRY_DAYS,
  names,
} from "./names.ts";

/**
 * REQ-INFRA-002: the parts of the grid that exist before any image does:
 * the runner image repository, the report bucket, the run ledger and the alarms.
 */
export class GridStorageStack extends Stack {
  readonly repository: ecr.Repository;
  readonly bucket: s3.Bucket;
  readonly ledger: dynamodb.Table;

  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    // REQ-COST-002: keep only the newest image.
    this.repository = new ecr.Repository(this, "RunnerRepository", {
      repositoryName: names.repository,
      removalPolicy: RemovalPolicy.DESTROY,
      emptyOnDelete: true,
      imageScanOnPush: false,
      lifecycleRules: [
        { description: "Keep only the newest image", maxImageCount: 1 },
      ],
    });

    // REQ-COST-003, REQ-SEC-005
    this.bucket = new s3.Bucket(this, "ReportBucket", {
      bucketName: names.bucket(this.account, this.region),
      removalPolicy: RemovalPolicy.DESTROY,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      encryption: s3.BucketEncryption.S3_MANAGED,
      lifecycleRules: [
        {
          id: "expire-reports",
          expiration: Duration.days(REPORT_EXPIRY_DAYS),
          abortIncompleteMultipartUploadAfter: Duration.days(1),
        },
      ],
    });

    // REQ-COST-005: provisioned capacity well inside the free allowance.
    this.ledger = new dynamodb.Table(this, "Ledger", {
      tableName: names.table,
      partitionKey: { name: "month", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "id", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PROVISIONED,
      readCapacity: 2,
      writeCapacity: 2,
      removalPolicy: RemovalPolicy.DESTROY,
    });

    // REQ-COST-010: the alert topic lives in the bootstrap stack, which holds the owner's email.
    const topic = sns.Topic.fromTopicArn(
      this,
      "AlertTopic",
      `arn:${this.partition}:sns:${this.region}:${this.account}:${names.alertTopic}`,
    );
    const alarmAction = new cwActions.SnsAction(topic);
    const runnerMetric = (metricName: string): cloudwatch.Metric =>
      new cloudwatch.Metric({
        namespace: "AWS/Lambda",
        metricName,
        dimensionsMap: { FunctionName: names.function },
        statistic: "Sum",
        period: Duration.days(1),
      });

    const errors = new cloudwatch.Alarm(this, "RunnerErrors", {
      alarmName: `${names.function}-errors`,
      alarmDescription: "The grid runner reported an error today.",
      metric: runnerMetric("Errors"),
      threshold: 1,
      evaluationPeriods: 1,
      comparisonOperator:
        cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    });
    errors.addAlarmAction(alarmAction);

    const runaway = new cloudwatch.Alarm(this, "RunnerRunaway", {
      alarmName: `${names.function}-runaway`,
      alarmDescription: `More than ${MAX_DAILY_INVOCATIONS} runner invocations today. Check for a loop.`,
      metric: runnerMetric("Invocations"),
      threshold: MAX_DAILY_INVOCATIONS,
      evaluationPeriods: 1,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    });
    runaway.addAlarmAction(alarmAction);
  }
}
