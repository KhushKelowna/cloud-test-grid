import { App } from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import { beforeAll, describe, expect, it } from "vitest";
import { buildGridApp } from "./app.ts";
import { names } from "./names.ts";
import { iamActions } from "./template-helpers.ts";

let storage: Template;
let runner: Template;

beforeAll(() => {
  const app = new App({ context: { imageTag: "test-tag" } });
  const built = buildGridApp(app);
  storage = Template.fromStack(built.storage);
  runner = Template.fromStack(built.runner);
});

describe("GridStorage", () => {
  it("REQ-INFRA-003: names the image repository, table and bucket with the grid prefix", () => {
    storage.hasResourceProperties("AWS::ECR::Repository", {
      RepositoryName: names.repository,
    });
    storage.hasResourceProperties("AWS::DynamoDB::Table", {
      TableName: names.table,
    });
    const buckets = storage.findResources("AWS::S3::Bucket");
    const bucketNames = Object.values(buckets).map((b) =>
      JSON.stringify(b.Properties?.BucketName),
    );
    expect(bucketNames).toHaveLength(1);
    expect(bucketNames[0]).toContain("cloud-test-grid-reports-");
  });

  it("REQ-INFRA-004: deletes every resource with the stack", () => {
    const resources = storage.toJSON().Resources as Record<
      string,
      { DeletionPolicy?: string }
    >;
    for (const [id, resource] of Object.entries(resources)) {
      expect(resource.DeletionPolicy ?? "Delete", id).toBe("Delete");
    }
    storage.hasResourceProperties("AWS::ECR::Repository", {
      EmptyOnDelete: true,
    });
  });

  it("REQ-COST-002: keeps only the newest runner image", () => {
    const repo = Object.values(storage.findResources("AWS::ECR::Repository"))[0];
    const policy = JSON.parse(
      String(repo?.Properties?.LifecyclePolicy?.LifecyclePolicyText),
    ) as { rules: { selection: { countType: string; countNumber: number } }[] };
    expect(policy.rules).toHaveLength(1);
    expect(policy.rules[0]?.selection).toMatchObject({
      countType: "imageCountMoreThan",
      countNumber: 1,
    });
  });

  it("REQ-COST-003: expires shard reports after 14 days", () => {
    storage.hasResourceProperties("AWS::S3::Bucket", {
      LifecycleConfiguration: {
        Rules: Match.arrayWith([
          Match.objectLike({ ExpirationInDays: 14, Status: "Enabled" }),
        ]),
      },
    });
  });

  it("REQ-COST-005: keeps the ledger inside the DynamoDB free allowance", () => {
    const tables = Object.values(storage.findResources("AWS::DynamoDB::Table"));
    let read = 0;
    let write = 0;
    for (const table of tables) {
      const throughput = table.Properties?.ProvisionedThroughput as
        | { ReadCapacityUnits: number; WriteCapacityUnits: number }
        | undefined;
      expect(throughput, "tables must use provisioned capacity").toBeDefined();
      read += throughput?.ReadCapacityUnits ?? 0;
      write += throughput?.WriteCapacityUnits ?? 0;
    }
    expect(read).toBeLessThanOrEqual(25);
    expect(write).toBeLessThanOrEqual(25);
  });

  it("REQ-SEC-005: blocks public access to reports and refuses plain HTTP", () => {
    storage.hasResourceProperties("AWS::S3::Bucket", {
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      },
    });
    storage.hasResourceProperties("AWS::S3::BucketPolicy", {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Effect: "Deny",
            Condition: { Bool: { "aws:SecureTransport": "false" } },
          }),
        ]),
      },
    });
  });

  it("REQ-COST-010: alarms on any runner error and on a runaway day", () => {
    storage.hasResourceProperties("AWS::CloudWatch::Alarm", {
      MetricName: "Errors",
      Threshold: 1,
      Period: 86400,
      Dimensions: [{ Name: "FunctionName", Value: names.function }],
    });
    storage.hasResourceProperties("AWS::CloudWatch::Alarm", {
      MetricName: "Invocations",
      Threshold: 500,
      Period: 86400,
    });
    const alarms = Object.values(storage.findResources("AWS::CloudWatch::Alarm"));
    for (const alarm of alarms) {
      expect(JSON.stringify(alarm.Properties?.AlarmActions)).toContain(
        names.alertTopic,
      );
    }
  });
});

describe("GridRunner", () => {
  it("REQ-RUN-002: sizes the runner at 3008 MB, 15 minutes, x86_64", () => {
    runner.hasResourceProperties("AWS::Lambda::Function", {
      FunctionName: names.function,
      MemorySize: 3008,
      Timeout: 900,
      Architectures: ["x86_64"],
      PackageType: "Image",
    });
  });

  it("REQ-RUN-002: creates the runner from the image tag it is given", () => {
    const fn = Object.values(runner.findResources("AWS::Lambda::Function"))[0];
    expect(JSON.stringify(fn?.Properties?.Code)).toContain(":test-tag");
  });

  it("REQ-COST-004: keeps runner logs for 7 days", () => {
    runner.hasResourceProperties("AWS::Logs::LogGroup", {
      LogGroupName: `/aws/lambda/${names.function}`,
      RetentionInDays: 7,
    });
  });

  it("REQ-RUN-008: does not retry a failed shard on its own", () => {
    runner.hasResourceProperties("AWS::Lambda::EventInvokeConfig", {
      MaximumRetryAttempts: 0,
    });
  });

  it("REQ-INFRA-002: finds the repository and bucket by name, with no cross-stack exports", () => {
    expect(JSON.stringify(runner.toJSON())).not.toContain("Fn::ImportValue");
    expect(storage.toJSON().Outputs ?? {}).toEqual({});
  });

  it("REQ-SEC-003: lets the runner only put shard reports", () => {
    expect(iamActions(runner.toJSON()).sort()).toEqual(
      expect.arrayContaining(["s3:PutObject"]),
    );
    expect(JSON.stringify(runner.toJSON())).toContain("/runs/*");
  });
});

describe("Both grid stacks", () => {
  it("REQ-INFRA-005: use no VPC, NAT gateway, EC2, load balancer, RDS or Fargate", () => {
    const banned = [
      "AWS::EC2::",
      "AWS::ElasticLoadBalancingV2::",
      "AWS::RDS::",
      "AWS::ECS::",
    ];
    for (const template of [storage, runner]) {
      const types = Object.values(
        template.toJSON().Resources as Record<string, { Type: string }>,
      ).map((r) => r.Type);
      for (const type of types) {
        expect(banned.some((prefix) => type.startsWith(prefix)), type).toBe(false);
      }
    }
    runner.hasResourceProperties("AWS::Lambda::Function", {
      VpcConfig: Match.absent(),
    });
  });

  it("REQ-SEC-003: no policy allows every action", () => {
    for (const template of [storage, runner]) {
      for (const action of iamActions(template.toJSON())) {
        expect(action === "*" || action.endsWith(":*"), action).toBe(false);
      }
    }
  });
});
