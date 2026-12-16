import type { FixturePackId } from "difftorule-fixtures";

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asObject(value: unknown, label: string): Record<string, unknown> {
  if (!isPlainRecord(value)) {
    throw new Error(`Invalid ${label}: expected an options object`);
  }
  return value;
}

function readRequiredString(
  obj: Record<string, unknown>,
  key: string,
): string {
  const val = obj[key];
  if (typeof val !== "string" || val.trim().length === 0) {
    throw new Error(`Missing or invalid required option "--${key}"`);
  }
  return val;
}

function readOptionalString(
  obj: Record<string, unknown>,
  key: string,
): string | undefined {
  const val = obj[key];
  if (val === undefined) {
    return undefined;
  }
  if (typeof val !== "string" || val.trim().length === 0) {
    throw new Error(`Invalid option "--${key}": expected a non-empty string`);
  }
  return val;
}

function readBoolean(
  obj: Record<string, unknown>,
  key: string,
  defaultValue: boolean,
): boolean {
  const val = obj[key];
  if (val === undefined) {
    return defaultValue;
  }
  if (typeof val !== "boolean") {
    throw new Error(`Invalid option "--${key}": expected a boolean`);
  }
  return val;
}

export function parseFixturePackId(raw: string | undefined): FixturePackId {
  const value = raw ?? "bpi2019";
  if (
    value === "bpi2019" ||
    value === "supplier-rescheduling" ||
    value === "finance-reconciliation"
  ) {
    return value;
  }
  throw new Error(
    `Unknown demo pack "${value}". Expected bpi2019 | supplier-rescheduling | finance-reconciliation.`,
  );
}

export interface DemoOptions {
  readonly corruptJan2: boolean;
  readonly json: boolean;
}

export function parseDemoOptions(raw: unknown): DemoOptions {
  const obj = asObject(raw, "demo options");
  return {
    corruptJan2: readBoolean(obj, "corruptJan2", false),
    json: readBoolean(obj, "json", false),
  };
}

export interface DiscoverOptions {
  readonly before: string;
  readonly after: string;
  readonly keys: string;
  readonly targets: string;
  readonly predictors?: string;
  readonly sheet?: string;
  readonly out?: string;
  readonly recipeId?: string;
  readonly cycleId?: string;
  readonly markdown: boolean;
  readonly approve: boolean;
  readonly json: boolean;
}

export function parseDiscoverOptions(raw: unknown): DiscoverOptions {
  const obj = asObject(raw, "discover options");
  const markdown = readBoolean(obj, "markdown", false);
  const json = readBoolean(obj, "json", false);
  if (markdown && json) {
    throw new Error("Choose either --markdown or --json for discovery output.");
  }
  const predictors = readOptionalString(obj, "predictors");
  const sheet = readOptionalString(obj, "sheet");
  const out = readOptionalString(obj, "out");
  const recipeId = readOptionalString(obj, "recipeId");
  const cycleId = readOptionalString(obj, "cycleId");
  return {
    before: readRequiredString(obj, "before"),
    after: readRequiredString(obj, "after"),
    keys: readRequiredString(obj, "keys"),
    targets: readRequiredString(obj, "targets"),
    ...(predictors !== undefined ? { predictors } : {}),
    ...(sheet !== undefined ? { sheet } : {}),
    ...(out !== undefined ? { out } : {}),
    ...(recipeId !== undefined ? { recipeId } : {}),
    ...(cycleId !== undefined ? { cycleId } : {}),
    approve: readBoolean(obj, "approve", false),
    markdown,
    json,
  };
}

export interface ClarifyOptions {
  readonly recipe: string;
  readonly before: string;
  readonly after: string;
  readonly keys: string;
  readonly target: string;
  readonly answer: string;
  readonly predictors?: string;
  readonly sheet?: string;
  readonly out?: string;
  readonly approve: boolean;
  readonly json: boolean;
}

export function parseClarifyOptions(raw: unknown): ClarifyOptions {
  const obj = asObject(raw, "clarify options");
  const predictors = readOptionalString(obj, "predictors");
  const sheet = readOptionalString(obj, "sheet");
  const out = readOptionalString(obj, "out");
  return {
    recipe: readRequiredString(obj, "recipe"),
    before: readRequiredString(obj, "before"),
    after: readRequiredString(obj, "after"),
    keys: readRequiredString(obj, "keys"),
    target: readRequiredString(obj, "target"),
    answer: readRequiredString(obj, "answer"),
    ...(predictors !== undefined ? { predictors } : {}),
    ...(sheet !== undefined ? { sheet } : {}),
    ...(out !== undefined ? { out } : {}),
    approve: readBoolean(obj, "approve", true),
    json: readBoolean(obj, "json", false),
  };
}

export interface EvalOptions {
  readonly recipe: string;
  readonly before: string;
  readonly after: string;
  readonly notes?: string;
  readonly sheet?: string;
  readonly cycleId?: string;
  readonly recordedDemo: boolean;
  readonly llmUrl?: string;
  readonly llmModel?: string;
  readonly llmKeyEnv?: string;
  readonly json: boolean;
}

export function parseEvalOptions(raw: unknown): EvalOptions {
  const obj = asObject(raw, "eval options");
  const notes = readOptionalString(obj, "notes");
  const sheet = readOptionalString(obj, "sheet");
  const cycleId = readOptionalString(obj, "cycleId");
  const llmUrl = readOptionalString(obj, "llmUrl");
  const llmModel = readOptionalString(obj, "llmModel");
  const llmKeyEnv = readOptionalString(obj, "llmKeyEnv");
  return {
    recipe: readRequiredString(obj, "recipe"),
    before: readRequiredString(obj, "before"),
    after: readRequiredString(obj, "after"),
    ...(notes !== undefined ? { notes } : {}),
    ...(sheet !== undefined ? { sheet } : {}),
    ...(cycleId !== undefined ? { cycleId } : {}),
    recordedDemo: readBoolean(obj, "recordedDemo", false),
    ...(llmUrl !== undefined ? { llmUrl } : {}),
    ...(llmModel !== undefined ? { llmModel } : {}),
    ...(llmKeyEnv !== undefined ? { llmKeyEnv } : {}),
    json: readBoolean(obj, "json", false),
  };
}

export interface ApplyOptions {
  readonly recipe: string;
  readonly input: string;
  readonly notes?: string;
  readonly sheet?: string;
  readonly out?: string;
  readonly report?: string;
  readonly cycleId?: string;
  readonly recordedDemo: boolean;
  readonly llmUrl?: string;
  readonly llmModel?: string;
  readonly llmKeyEnv?: string;
  readonly json: boolean;
}

export function parseApplyOptions(raw: unknown): ApplyOptions {
  const obj = asObject(raw, "apply options");
  const notes = readOptionalString(obj, "notes");
  const sheet = readOptionalString(obj, "sheet");
  const out = readOptionalString(obj, "out");
  const report = readOptionalString(obj, "report");
  const cycleId = readOptionalString(obj, "cycleId");
  const llmUrl = readOptionalString(obj, "llmUrl");
  const llmModel = readOptionalString(obj, "llmModel");
  const llmKeyEnv = readOptionalString(obj, "llmKeyEnv");
  return {
    recipe: readRequiredString(obj, "recipe"),
    input: readRequiredString(obj, "input"),
    ...(notes !== undefined ? { notes } : {}),
    ...(sheet !== undefined ? { sheet } : {}),
    ...(out !== undefined ? { out } : {}),
    ...(report !== undefined ? { report } : {}),
    ...(cycleId !== undefined ? { cycleId } : {}),
    recordedDemo: readBoolean(obj, "recordedDemo", false),
    ...(llmUrl !== undefined ? { llmUrl } : {}),
    ...(llmModel !== undefined ? { llmModel } : {}),
    ...(llmKeyEnv !== undefined ? { llmKeyEnv } : {}),
    json: readBoolean(obj, "json", false),
  };
}

export interface ExportSqlOptions {
  readonly recipe: string;
  readonly table?: string;
  readonly out?: string;
  readonly json: boolean;
}

export function parseExportSqlOptions(raw: unknown): ExportSqlOptions {
  const obj = asObject(raw, "export-sql options");
  const table = readOptionalString(obj, "table");
  const out = readOptionalString(obj, "out");
  return {
    recipe: readRequiredString(obj, "recipe"),
    ...(table !== undefined ? { table } : {}),
    ...(out !== undefined ? { out } : {}),
    json: readBoolean(obj, "json", false),
  };
}
