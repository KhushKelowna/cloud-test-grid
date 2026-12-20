// REQ-INFRA-003: fixed resource names, so the deploy role can be limited to them.
export const PREFIX = "cloud-test-grid";
export const GITHUB_REPO = "KhushKelowna/cloud-test-grid";
export const GITHUB_BRANCH = "main";

export const names = {
  repository: `${PREFIX}-runner`,
  function: `${PREFIX}-runner`,
  table: `${PREFIX}-ledger`,
  alertTopic: `${PREFIX}-alerts`,
  deployRole: `${PREFIX}-github-deploy`,
  bucket: (account: string, region: string): string =>
    `${PREFIX}-reports-${account}-${region}`,
} as const;

// REQ-RUN-002
export const RUNNER_MEMORY_MB = 3008;
export const RUNNER_TIMEOUT_MINUTES = 15;
// REQ-COST-003, REQ-COST-004
export const REPORT_EXPIRY_DAYS = 14;
export const LOG_RETENTION_DAYS = 7;
// REQ-COST-010
export const MAX_DAILY_INVOCATIONS = 500;
