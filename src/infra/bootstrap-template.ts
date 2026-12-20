import { App } from "aws-cdk-lib";
import { BootstrapStack } from "./bootstrap-stack.ts";

/** REQ-SEC-001: the bootstrap stack's CloudFormation template, as committed JSON. */
export function bootstrapTemplate(): Record<string, unknown> {
  const app = new App();
  const stack = new BootstrapStack(app, "CloudTestGridBootstrap");
  const assembly = app.synth();
  return assembly.getStackByName(stack.stackName).template as Record<string, unknown>;
}

export function renderBootstrapTemplate(): string {
  return `${JSON.stringify(bootstrapTemplate(), null, 2)}\n`;
}
