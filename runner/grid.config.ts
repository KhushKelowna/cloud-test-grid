// REQ-RUN-009: copied into the suite folder of the runner image and used instead of the
// suite's own config. It changes how tests run in Lambda, never which tests run or what
// they expect. Not type-checked here: the suite brings @playwright/test.
import base from "./playwright.config.ts";

// No --single-process: with it, Chromium closes when a test's context closes, so every test
// after the first in a worker fails with "browser has been closed".
const lambdaChromiumArgs = [
  "--no-sandbox", // Lambda has no user namespaces for Chromium's sandbox.
  "--disable-dev-shm-usage", // Lambda's /dev/shm is tiny.
  "--disable-gpu",
];

const blobFile = process.env.PLAYWRIGHT_BLOB_OUTPUT_FILE ?? "/tmp/report/shard.zip";
const jsonFile = process.env.PLAYWRIGHT_JSON_OUTPUT_FILE ?? "/tmp/report/results.json";

export default {
  ...base,
  globalSetup: undefined, // REQ-RUN-004: the suite's setup only seeds local apps.
  outputDir: "/tmp/test-results",
  workers: 1,
  retries: 0, // REQ-RUN-008: a flaky test must show as flaky, not pass on a retry.
  reporter: [
    ["list"],
    ["blob", { outputFile: blobFile }],
    ["json", { outputFile: jsonFile }],
  ],
  projects: (base.projects ?? [])
    .filter((project) => project.name === "chromium")
    .map((project) => ({
      ...project,
      use: {
        ...project.use,
        launchOptions: {
          ...project.use?.launchOptions,
          args: [...(project.use?.launchOptions?.args ?? []), ...lambdaChromiumArgs],
        },
      },
    })),
};
