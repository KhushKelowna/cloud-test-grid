import { describe, expect, it } from "vitest";
import { actionsOnAnyResource, iamActions, iamStatements } from "./template-helpers.ts";

const template = {
  Resources: {
    Policy: {
      Type: "AWS::IAM::Policy",
      Properties: {
        PolicyDocument: {
          Statement: [
            { Effect: "Allow", Action: "s3:PutObject", Resource: "arn:aws:s3:::b/*" },
            { Effect: "Deny", Action: "s3:*", Resource: "*" },
          ],
        },
      },
    },
    Role: {
      Type: "AWS::IAM::Role",
      Properties: {
        Policies: [
          {
            PolicyDocument: {
              Statement: { Effect: "Allow", Action: ["ecr:GetAuthorizationToken"], Resource: "*" },
            },
          },
        ],
      },
    },
    Bucket: { Type: "AWS::S3::Bucket", Properties: {} },
  },
};

describe("template helpers", () => {
  it("REQ-SEC-003: finds statements in standalone and inline role policies", () => {
    expect(iamStatements(template)).toHaveLength(3);
  });

  it("REQ-SEC-003: lists only allowed actions", () => {
    expect(iamActions(template)).toEqual(["s3:PutObject", "ecr:GetAuthorizationToken"]);
  });

  it("REQ-SEC-002: lists the allowed actions that apply to every resource", () => {
    expect(actionsOnAnyResource(template)).toEqual(["ecr:GetAuthorizationToken"]);
  });

  it("REQ-SEC-003: handles a template with no resources", () => {
    expect(iamActions({})).toEqual([]);
  });
});
