/** Pure helpers that read synthesized CloudFormation templates. No AWS access. */

export interface PolicyStatement {
  Effect?: string;
  Action?: string | string[];
  Resource?: unknown;
}

interface TemplateLike {
  Resources?: Record<string, { Type?: string; Properties?: Record<string, unknown> }>;
}

function asArray<T>(value: T | T[] | undefined): T[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

/** Every IAM policy statement in a template: standalone policies and inline role policies. */
export function iamStatements(template: TemplateLike): PolicyStatement[] {
  const statements: PolicyStatement[] = [];
  for (const resource of Object.values(template.Resources ?? {})) {
    const props = resource.Properties ?? {};
    const documents: unknown[] = [];
    if (resource.Type === "AWS::IAM::Policy" || resource.Type === "AWS::IAM::ManagedPolicy") {
      documents.push(props.PolicyDocument);
    }
    if (resource.Type === "AWS::IAM::Role") {
      for (const policy of asArray(props.Policies as { PolicyDocument?: unknown }[] | undefined)) {
        documents.push(policy.PolicyDocument);
      }
    }
    for (const doc of documents) {
      const body = doc as { Statement?: PolicyStatement | PolicyStatement[] } | undefined;
      statements.push(...asArray(body?.Statement));
    }
  }
  return statements;
}

/** Every action allowed by an IAM policy in the template. */
export function iamActions(template: TemplateLike): string[] {
  return iamStatements(template)
    .filter((s) => (s.Effect ?? "Allow") === "Allow")
    .flatMap((s) => asArray(s.Action));
}

/** Actions allowed on every resource (`"Resource": "*"`). */
export function actionsOnAnyResource(template: TemplateLike): string[] {
  return iamStatements(template)
    .filter((s) => (s.Effect ?? "Allow") === "Allow")
    .filter((s) => asArray(s.Resource as unknown).includes("*"))
    .flatMap((s) => asArray(s.Action));
}
