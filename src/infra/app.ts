import { App } from "aws-cdk-lib";
import { GridRunnerStack } from "./runner-stack.ts";
import { GridStorageStack } from "./storage-stack.ts";

/** REQ-INFRA-002: the grid app. The bootstrap stack is not part of it (REQ-SEC-001). */
export function buildGridApp(app: App = new App()): {
  app: App;
  storage: GridStorageStack;
  runner: GridRunnerStack;
} {
  const env = {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION,
  };
  const imageTag = String(app.node.tryGetContext("imageTag") ?? "latest");
  const storage = new GridStorageStack(app, "GridStorage", { env });
  const runner = new GridRunnerStack(app, "GridRunner", {
    env,
    imageTag,
  });
  runner.addStackDependency(storage);
  return { app, storage, runner };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  buildGridApp().app.synth();
}
