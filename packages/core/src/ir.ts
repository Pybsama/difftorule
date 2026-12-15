import type { ExprIR, NumericCompareOp, PredicateIR, TableRow } from "./types.js";

export type EvalOutcome =
  | { readonly kind: "value"; readonly value: string }
  | { readonly kind: "abstain"; readonly reason: string };

export interface EvalContext {
  readonly row: TableRow;
  readonly resolvedColumns: Readonly<Record<string, string>>;
  readonly extractedFieldValues?: Readonly<Record<string, string>>;
}

function lookupCell(ctx: EvalContext, column: string): string | undefined {
  if (Object.prototype.hasOwnProperty.call(ctx.resolvedColumns, column)) {
    return ctx.resolvedColumns[column];
  }
  if (Object.prototype.hasOwnProperty.call(ctx.row.cells, column)) {
    return ctx.row.cells[column];
  }
  return undefined;
}

export function parseStrictNumber(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

export function parseIsoDateUtcMs(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const trimmed = raw.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ms = Date.UTC(year, month - 1, day);
  const check = new Date(ms);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return ms;
}

function compareNumbers(left: number, op: NumericCompareOp, right: number): boolean {
  switch (op) {
    case "=":
      return left === right;
    case "!=":
      return left !== right;
    case "<":
      return left < right;
    case "<=":
      return left <= right;
    case ">":
      return left > right;
    case ">=":
      return left >= right;
    default: {
      const _exhaustive: never = op;
      return _exhaustive;
    }
  }
}

export function evaluatePredicate(
  predicate: PredicateIR,
  ctx: EvalContext,
): boolean | null {
  switch (predicate.kind) {
    case "compare_num": {
      const n = parseStrictNumber(lookupCell(ctx, predicate.column));
      if (n === null) return null;
      return compareNumbers(n, predicate.op, predicate.threshold);
    }
    case "compare_str": {
      const v = lookupCell(ctx, predicate.column);
      if (v === undefined) return null;
      return predicate.op === "=" ? v === predicate.value : v !== predicate.value;
    }
    case "is_null": {
      const v = lookupCell(ctx, predicate.column);
      const isEmpty = v === undefined || v.trim().length === 0;
      return predicate.negated ? !isEmpty : isEmpty;
    }
    case "and": {
      const left = evaluatePredicate(predicate.left, ctx);
      if (left === false) return false;
      const right = evaluatePredicate(predicate.right, ctx);
      if (right === false) return false;
      if (left === null || right === null) return null;
      return true;
    }
    case "or": {
      const left = evaluatePredicate(predicate.left, ctx);
      if (left === true) return true;
      const right = evaluatePredicate(predicate.right, ctx);
      if (right === true) return true;
      if (left === null || right === null) return null;
      return false;
    }
    default: {
      const _exhaustive: never = predicate;
      return _exhaustive;
    }
  }
}

export function evaluateExpr(expr: ExprIR, ctx: EvalContext): EvalOutcome {
  switch (expr.kind) {
    case "identity": {
      const v = lookupCell(ctx, expr.sourceColumn);
      return v === undefined
        ? { kind: "abstain", reason: `Missing column ${expr.sourceColumn}` }
        : { kind: "value", value: v };
    }
    case "literal": {
      return { kind: "value", value: expr.value };
    }
    case "text_normalize": {
      const raw = lookupCell(ctx, expr.sourceColumn);
      if (raw === undefined) {
        return { kind: "abstain", reason: `Missing column ${expr.sourceColumn}` };
      }
      let next = expr.trim ? raw.trim() : raw;
      if (expr.stripPrefix && next.startsWith(expr.stripPrefix)) {
        next = next.slice(expr.stripPrefix.length);
      }
      if (expr.stripSuffix && next.endsWith(expr.stripSuffix)) {
        next = next.slice(0, next.length - expr.stripSuffix.length);
      }
      if (expr.casing === "upper") {
        next = next.toUpperCase();
      } else if (expr.casing === "lower") {
        next = next.toLowerCase();
      }
      return { kind: "value", value: next };
    }
    case "mapping": {
      const raw = lookupCell(ctx, expr.sourceColumn);
      if (raw === undefined) {
        return { kind: "abstain", reason: `Missing column ${expr.sourceColumn}` };
      }
      if (Object.prototype.hasOwnProperty.call(expr.entries, raw)) {
        const mapped = expr.entries[raw];
        if (mapped !== undefined) {
          return { kind: "value", value: mapped };
        }
      }
      if (expr.onUnmapped === "copy") {
        return { kind: "value", value: raw };
      }
      return { kind: "abstain", reason: `Unmapped category "${raw}" in ${expr.sourceColumn}` };
    }
    case "numeric_op": {
      const left = parseStrictNumber(lookupCell(ctx, expr.leftColumn));
      if (left === null) {
        return { kind: "abstain", reason: `Non-numeric value in ${expr.leftColumn}` };
      }
      const right =
        expr.operand.kind === "constant"
          ? expr.operand.value
          : parseStrictNumber(lookupCell(ctx, expr.operand.column));
      if (right === null) {
        return { kind: "abstain", reason: "Non-numeric right operand" };
      }
      const rawResult =
        expr.op === "add" ? left + right : expr.op === "sub" ? left - right : left * right;
      const precision = expr.precision ?? 2;
      const formatted = Number.isInteger(rawResult) && expr.precision === undefined
        ? String(rawResult)
        : rawResult.toFixed(precision);
      return { kind: "value", value: formatted };
    }
    case "date_offset": {
      const ms = parseIsoDateUtcMs(lookupCell(ctx, expr.sourceColumn));
      if (ms === null) {
        return { kind: "abstain", reason: `Invalid ISO date in ${expr.sourceColumn}` };
      }
      const shifted = new Date(ms + expr.offsetDays * 86_400_000);
      return { kind: "value", value: shifted.toISOString().slice(0, 10) };
    }
    case "date_diff_days": {
      const endMs = parseIsoDateUtcMs(lookupCell(ctx, expr.endColumn));
      const startMs = parseIsoDateUtcMs(lookupCell(ctx, expr.startColumn));
      if (endMs === null || startMs === null) {
        return {
          kind: "abstain",
          reason: `Invalid ISO date in ${expr.endColumn} or ${expr.startColumn}`,
        };
      }
      const days = Math.round((endMs - startMs) / 86_400_000);
      return { kind: "value", value: String(days) };
    }
    case "conditional": {
      const verdict = evaluatePredicate(expr.predicate, ctx);
      if (verdict === null) {
        return { kind: "abstain", reason: "Missing/invalid value for condition" };
      }
      return verdict ? evaluateExpr(expr.thenExpr, ctx) : evaluateExpr(expr.elseExpr, ctx);
    }
    case "tiered_conditional": {
      for (const branch of expr.branches) {
        const verdict = evaluatePredicate(branch.predicate, ctx);
        if (verdict === null) {
          return { kind: "abstain", reason: "Missing/invalid value in tiered condition" };
        }
        if (verdict) {
          return evaluateExpr(branch.expr, ctx);
        }
      }
      return evaluateExpr(expr.elseExpr, ctx);
    }
    case "dependency_ref": {
      const v = ctx.resolvedColumns[expr.targetColumn];
      return v === undefined
        ? { kind: "abstain", reason: `Unresolved upstream dependency ${expr.targetColumn}` }
        : { kind: "value", value: v };
    }
    case "evidence_extract": {
      const extracted = ctx.extractedFieldValues?.[expr.field];
      return extracted === undefined
        ? { kind: "abstain", reason: `Missing verified evidence for ${expr.field}` }
        : { kind: "value", value: extracted };
    }
    case "abstain": {
      return { kind: "abstain", reason: expr.reason };
    }
    default: {
      const _exhaustive: never = expr;
      return _exhaustive;
    }
  }
}

export function formatPredicate(p: PredicateIR): string {
  switch (p.kind) {
    case "compare_num":
      return `${p.column} ${p.op} ${p.threshold}`;
    case "compare_str":
      return `${p.column} ${p.op} "${p.value}"`;
    case "is_null":
      return p.negated ? `${p.column} IS NOT NULL` : `${p.column} IS NULL`;
    case "and":
      return `(${formatPredicate(p.left)} AND ${formatPredicate(p.right)})`;
    case "or":
      return `(${formatPredicate(p.left)} OR ${formatPredicate(p.right)})`;
    default: {
      const _exhaustive: never = p;
      return _exhaustive;
    }
  }
}

export function formatExpr(expr: ExprIR): string {
  switch (expr.kind) {
    case "identity":
      return `COPY(${expr.sourceColumn})`;
    case "literal":
      return `"${expr.value}"`;
    case "text_normalize": {
      const steps: string[] = [];
      if (expr.trim) steps.push("TRIM");
      if (expr.stripPrefix) steps.push(`STRIP_PREFIX("${expr.stripPrefix}")`);
      if (expr.stripSuffix) steps.push(`STRIP_SUFFIX("${expr.stripSuffix}")`);
      if (expr.casing !== "none") steps.push(expr.casing.toUpperCase());
      return `${steps.join(".")}(${expr.sourceColumn})`;
    }
    case "mapping":
      return `MAP(${expr.sourceColumn}, ${Object.keys(expr.entries).length} keys, unmapped=${expr.onUnmapped})`;
    case "numeric_op": {
      const opSym = expr.op === "add" ? "+" : expr.op === "sub" ? "-" : "*";
      const rhs = expr.operand.kind === "constant" ? String(expr.operand.value) : expr.operand.column;
      return `${expr.leftColumn} ${opSym} ${rhs}`;
    }
    case "date_offset":
      return `DATE_ADD_DAYS(${expr.sourceColumn}, ${expr.offsetDays})`;
    case "date_diff_days":
      return `DATE_DIFF_DAYS(${expr.endColumn}, ${expr.startColumn})`;
    case "conditional":
      return `IF ${formatPredicate(expr.predicate)} THEN ${formatExpr(expr.thenExpr)} ELSE ${formatExpr(expr.elseExpr)}`;
    case "tiered_conditional":
      return (
        expr.branches
          .map((b) => `IF ${formatPredicate(b.predicate)} THEN ${formatExpr(b.expr)}`)
          .join(" ELSE ") + ` ELSE ${formatExpr(expr.elseExpr)}`
      );
    case "dependency_ref":
      return `REF(${expr.targetColumn})`;
    case "evidence_extract":
      return `EXTRACT_EVIDENCE(${expr.field})`;
    case "abstain":
      return `ABSTAIN("${expr.reason}")`;
    default: {
      const _exhaustive: never = expr;
      return _exhaustive;
    }
  }
}
