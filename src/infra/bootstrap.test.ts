import { readFileSync } from "node:fs";
import { App } from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import { beforeAll, describe, expect, it } from "vitest";
import { BootstrapStack } from "./bootstrap-stack.ts";
import { renderBootstrapTemplate } from "./bootstrap-template.ts";
import { GITHUB_REPO, names } from "./names.ts";
import { actionsOnAnyResource, iamActions, iamStatements } from "./template-helpers.ts";

let template: Template;

beforeAll(() => {
  template = Template.fromStack(new BootstrapStack(new App(), "Bootstrap"));
});

describe("Bootstrap stack", () => {
  it("REQ-SEC-001: the committed template matches the stack", () => {
    const committed = readFileSync(
      new URL("../../bootstrap/github-oidc.json", import.meta.url),
      "utf8",
    );
    expect(committed).toBe(renderBootstrapTemplate());
  });

  it("REQ-SEC-001: deploys from the console without cdk bootstrap", () => {
    const json = template.toJSON() as { Parameters?: Record<string, unknown>; Rules?: unknown };
    expect(Object.keys(json.Parameters ?? {})).toEqual(["AlertEmail"]);
    expect(json.Rules).toBeUndefined();
    expect(JSON.stringify(json)).not.toContain("cdk-bootstrap");
    template.resourceCountIs("AWS::CDK::Metadata", 0);
  });

  it("REQ-SEC-004: trusts GitHub's OIDC provider instead of creating access keys", () => {
    template.hasResourceProperties("AWS::IAM::OIDCProvider", {
      Url: "https://token.actions.githubusercontent.com",
      ClientIdList: ["sts.amazonaws.com"],
    });
    template.resourceCountIs("AWS::IAM::AccessKey", 0);
    template.resourceCountIs("AWS::IAM::User", 0);
  });

  it("REQ-SEC-002: only the main branch of this repo can assume the deploy role, for an hour", () => {
    template.hasResourceProperties("AWS::IAM::Role", {
      RoleName: names.deployRole,
      MaxSessionDuration: 3600,
      AssumeRolePolicyDocument: {
        Statement: [
          Match.objectLike({
            Action: "sts:AssumeRoleWithWebIdentity",
            Condition: {
              StringEquals: {
                "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
                "token.actions.githubusercontent.com:sub": `repo:${GITHUB_REPO}:ref:refs/heads/main`,
              },
            },
          }),
        ],
      },
    });
  });

  it("REQ-SEC-002: the only action on every resource is ecr:GetAuthorizationToken", () => {
    expect(actionsOnAnyResource(template.toJSON())).toEqual(["ecr:GetAuthorizationToken"]);
  });

  it("REQ-SEC-002: every other permission names a grid resource or a CDK bootstrap role", () => {
    for (const statement of iamStatements(template.toJSON())) {
      const resources = JSON.stringify(statement.Resource);
      if (resources === '["*"]' || resources === '"*"') continue;
      expect(resources).toMatch(/cloud-test-grid|role\/cdk-\*/);
    }
  });

  it("REQ-SEC-003: no policy allows every action", () => {
    for (const action of iamActions(template.toJSON())) {
      expect(action === "*" || action.endsWith(":*"), action).toBe(false);
    }
  });

  it("REQ-COST-006: a zero-spend budget alerts on any actual charge", () => {
    template.hasResourceProperties("AWS::Budgets::Budget", {
      Budget: Match.objectLike({
        BudgetType: "COST",
        TimeUnit: "MONTHLY",
        BudgetLimit: { Amount: 0.01, Unit: "USD" },
      }),
      NotificationsWithSubscribers: [
        Match.objectLike({
          Notification: Match.objectLike({ NotificationType: "ACTUAL", Threshold: 100 }),
          Subscribers: [{ SubscriptionType: "EMAIL", Address: { Ref: "AlertEmail" } }],
        }),
      ],
    });
  });

  it("REQ-COST-006: a $1 budget alerts at 50% and 100% of forecast spend", () => {
    template.hasResourceProperties("AWS::Budgets::Budget", {
      Budget: Match.objectLike({ BudgetLimit: { Amount: 1, Unit: "USD" } }),
      NotificationsWithSubscribers: [
        Match.objectLike({ Notification: Match.objectLike({ NotificationType: "FORECASTED", Threshold: 50 }) }),
        Match.objectLike({ Notification: Match.objectLike({ NotificationType: "FORECASTED", Threshold: 100 }) }),
      ],
    });
  });

  it("REQ-COST-010: the alert topic emails the owner and has the name the alarms use", () => {
    template.hasResourceProperties("AWS::SNS::Topic", { TopicName: names.alertTopic });
    template.hasResourceProperties("AWS::SNS::Subscription", {
      Protocol: "email",
      Endpoint: { Ref: "AlertEmail" },
    });
  });

  it("REQ-SEC-004: outputs the deploy role ARN for the AWS_ROLE_ARN variable", () => {
    template.hasOutput("DeployRoleArn", {});
  });
});
