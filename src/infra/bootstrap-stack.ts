import {
  CfnOutput,
  CfnParameter,
  DefaultStackSynthesizer,
  Duration,
  Stack,
  type StackProps,
  aws_budgets as budgets,
  aws_iam as iam,
  aws_sns as sns,
  aws_sns_subscriptions as subs,
} from "aws-cdk-lib";
import type { Construct } from "constructs";
import { GITHUB_BRANCH, GITHUB_REPO, names } from "./names.ts";

const GITHUB_OIDC_HOST = "token.actions.githubusercontent.com";

/**
 * REQ-SEC-001: the one-time stack the owner deploys from the CloudFormation console.
 * It needs no `cdk bootstrap`, so it is synthesized without the bootstrap version check.
 */
export class BootstrapStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, {
      ...props,
      description:
        "cloud-test-grid one-time setup: GitHub OIDC deploy role, alert topic and budgets.",
      synthesizer: new DefaultStackSynthesizer({
        generateBootstrapVersionRule: false,
      }),
      analyticsReporting: false,
    });

    const email = new CfnParameter(this, "AlertEmail", {
      type: "String",
      description: "Email address for budget and alarm alerts.",
      allowedPattern: "^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$",
      constraintDescription: "must be an email address",
    });

    // REQ-COST-010: alarms in GridStorage publish here by name.
    const topic = new sns.Topic(this, "AlertTopic", {
      topicName: names.alertTopic,
      displayName: "cloud-test-grid alerts",
    });
    topic.addSubscription(new subs.EmailSubscription(email.valueAsString));

    // REQ-SEC-002, REQ-SEC-004: GitHub OIDC instead of access keys.
    const provider = new iam.CfnOIDCProvider(this, "GitHubOidc", {
      url: `https://${GITHUB_OIDC_HOST}`,
      clientIdList: ["sts.amazonaws.com"],
    });

    const role = new iam.Role(this, "DeployRole", {
      roleName: names.deployRole,
      description: `Assumed by GitHub Actions on ${GITHUB_REPO}@${GITHUB_BRANCH} only.`,
      maxSessionDuration: Duration.hours(1),
      assumedBy: new iam.FederatedPrincipal(
        provider.attrArn,
        {
          StringEquals: {
            [`${GITHUB_OIDC_HOST}:aud`]: "sts.amazonaws.com",
            [`${GITHUB_OIDC_HOST}:sub`]: `repo:${GITHUB_REPO}:ref:refs/heads/${GITHUB_BRANCH}`,
          },
        },
        "sts:AssumeRoleWithWebIdentity",
      ),
    });

    const arn = (service: string, resource: string, region = this.region): string =>
      `arn:${this.partition}:${service}:${region}:${this.account}:${resource}`;

    role.addToPolicy(
      new iam.PolicyStatement({
        sid: "UseCdkBootstrapRoles",
        actions: ["sts:AssumeRole"],
        resources: [`arn:${this.partition}:iam::${this.account}:role/cdk-*`],
      }),
    );
    role.addToPolicy(
      new iam.PolicyStatement({
        sid: "InvokeRunner",
        actions: ["lambda:InvokeFunction", "lambda:GetFunction"],
        resources: [arn("lambda", `function:${names.function}`)],
      }),
    );
    const bucket = names.bucket(this.account, this.region);
    role.addToPolicy(
      new iam.PolicyStatement({
        sid: "ReadWriteReports",
        actions: ["s3:ListBucket", "s3:GetObject", "s3:PutObject", "s3:DeleteObject"],
        resources: [
          `arn:${this.partition}:s3:::${bucket}`,
          `arn:${this.partition}:s3:::${bucket}/*`,
        ],
      }),
    );
    role.addToPolicy(
      new iam.PolicyStatement({
        sid: "UseLedger",
        actions: ["dynamodb:Query", "dynamodb:PutItem", "dynamodb:BatchWriteItem"],
        resources: [arn("dynamodb", `table/${names.table}`)],
      }),
    );
    role.addToPolicy(
      new iam.PolicyStatement({
        sid: "PushRunnerImage",
        actions: [
          "ecr:BatchCheckLayerAvailability",
          "ecr:BatchGetImage",
          "ecr:CompleteLayerUpload",
          "ecr:DescribeImages",
          "ecr:BatchDeleteImage",
          "ecr:InitiateLayerUpload",
          "ecr:PutImage",
          "ecr:UploadLayerPart",
        ],
        resources: [arn("ecr", `repository/${names.repository}`)],
      }),
    );
    role.addToPolicy(
      new iam.PolicyStatement({
        sid: "EcrLogin",
        // AWS does not allow this action to be limited to a resource.
        actions: ["ecr:GetAuthorizationToken"],
        resources: ["*"],
      }),
    );

    new CfnOutput(this, "DeployRoleArn", {
      description: "Paste this into the GitHub repository variable AWS_ROLE_ARN.",
      value: role.roleArn,
    });

    // REQ-COST-006: budgets are global and billed in USD.
    const subscribers = [
      { subscriptionType: "EMAIL", address: email.valueAsString },
    ];
    new budgets.CfnBudget(this, "ZeroSpendBudget", {
      budget: {
        budgetName: "cloud-test-grid-zero-spend",
        budgetType: "COST",
        timeUnit: "MONTHLY",
        budgetLimit: { amount: 0.01, unit: "USD" },
      },
      notificationsWithSubscribers: [
        {
          notification: {
            notificationType: "ACTUAL",
            comparisonOperator: "GREATER_THAN",
            threshold: 100,
            thresholdType: "PERCENTAGE",
          },
          subscribers,
        },
      ],
    });
    new budgets.CfnBudget(this, "MonthlyBudget", {
      budget: {
        budgetName: "cloud-test-grid-monthly-1-usd",
        budgetType: "COST",
        timeUnit: "MONTHLY",
        budgetLimit: { amount: 1, unit: "USD" },
      },
      notificationsWithSubscribers: [50, 100].map((threshold) => ({
        notification: {
          notificationType: "FORECASTED",
          comparisonOperator: "GREATER_THAN",
          threshold,
          thresholdType: "PERCENTAGE",
        },
        subscribers,
      })),
    });
  }
}
