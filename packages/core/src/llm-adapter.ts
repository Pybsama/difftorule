import { z } from "zod";
import { parseStrictNumber } from "./ir.js";
import { parseExtractionProposal } from "./schemas.js";
import {
  parseEvidenceId,
  type BusinessKey,
  type ColumnName,
  type EvidenceId,
  type EvidenceNote,
  type ExtractionProposal,
  type TableRow,
} from "./types.js";

export interface FetchResponseLike {
  readonly ok: boolean;
  readonly status: number;
  json(): Promise<unknown>;
}

export interface FetchRequestInitLike {
  readonly method?: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
  readonly signal?: unknown;
}

export type FetchLike = (
  input: string,
  init?: FetchRequestInitLike,
) => Promise<FetchResponseLike>;

declare const fetch: FetchLike | undefined;
declare const AbortController:
  | (new () => { readonly signal: unknown; abort(): void })
  | undefined;
declare function setTimeout(cb: () => void, ms: number): unknown;
declare function clearTimeout(handle: unknown): void;

export interface ExtractionRequest {
  readonly businessKey: BusinessKey;
  readonly targetColumns: readonly ColumnName[];
  readonly row: TableRow;
  readonly notes: readonly EvidenceNote[];
  readonly expectedTotalQuantity?: number;
}

export interface EvidenceExtractor {
  readonly mode: "live_llm" | "recorded";
  extract(request: ExtractionRequest): Promise<ExtractionProposal>;
}

export interface VerifiedExtractionResult {
  readonly verified: boolean;
  readonly proposal: ExtractionProposal;
  readonly reason: string;
}

const CONTRADICTION_PATTERNS: readonly RegExp[] = [
  /\bdo not auto[- ]?escalate\b/i,
  /\bexecutive sign[- ]?off\b/i,
  /\bwaiver instead\b/i,
  /\bhold pending\b/i,
  /\bschedule tbd\b/i,
];

function containsHoldOrContradiction(text: string): boolean {
  return CONTRADICTION_PATTERNS.some((pattern) => pattern.test(text));
}

export function verifyExtractionProposal(options: {
  readonly proposal: ExtractionProposal;
  readonly notes: readonly EvidenceNote[];
  readonly row?: TableRow;
  readonly expectedTotalColumn?: ColumnName;
}): VerifiedExtractionResult {
  let validated: ExtractionProposal;
  try {
    validated = parseExtractionProposal(options.proposal);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Invalid extraction proposal schema";
    return {
      verified: false,
      proposal: options.proposal,
      reason: `Schema validation failed: ${msg}`,
    };
  }

  if (validated.abstained) {
    return {
      verified: false,
      proposal: validated,
      reason: validated.reason || "Extractor abstained from proposing values.",
    };
  }

  if (validated.conflictingEvidenceIds !== undefined && validated.conflictingEvidenceIds.length > 0) {
    return {
      verified: false,
      proposal: {
        ...validated,
        abstained: true,
        reason: `Conflicting evidence IDs reported: ${validated.conflictingEvidenceIds.join(", ")}`,
      },
      reason: `Conflicting evidence IDs detected (${validated.conflictingEvidenceIds.join(", ")}).`,
    };
  }

  const keyNotes = options.notes.filter((n) => n.businessKey === validated.businessKey);
  if (keyNotes.length === 0) {
    return {
      verified: false,
      proposal: {
        ...validated,
        abstained: true,
        reason: `No source evidence note found for business key "${validated.businessKey}".`,
      },
      reason: `No source evidence note found for business key "${validated.businessKey}".`,
    };
  }

  const trimmedQuote = validated.quotedSpan.trim();
  if (trimmedQuote.length === 0) {
    return {
      verified: false,
      proposal: {
        ...validated,
        abstained: true,
        reason: "Missing verbatim quotedSpan.",
      },
      reason: "Missing verbatim quotedSpan.",
    };
  }

  const matchedNote =
    keyNotes.find(
      (n) => n.evidenceId === validated.evidenceId && n.text.includes(trimmedQuote),
    ) ?? keyNotes.find((n) => n.text.includes(trimmedQuote));

  if (matchedNote === undefined) {
    return {
      verified: false,
      proposal: {
        ...validated,
        abstained: true,
        reason: "Quoted span does not appear verbatim in source evidence notes.",
      },
      reason: "Quoted span verification failed: quote is not a verbatim substring of source notes.",
    };
  }

  // Check multi-note contradictions (e.g. supplier confirmation vs planner waiver/hold)
  if (keyNotes.length > 1) {
    const otherConflicting = keyNotes.filter(
      (n) =>
        n.evidenceId !== matchedNote.evidenceId &&
        (n.source !== matchedNote.source || containsHoldOrContradiction(n.text)),
    );
    if (otherConflicting.length > 0) {
      const conflictIds: readonly EvidenceId[] = [
        matchedNote.evidenceId,
        ...otherConflicting.map((n) => n.evidenceId),
      ];
      return {
        verified: false,
        proposal: {
          ...validated,
          abstained: true,
          conflictingEvidenceIds: conflictIds,
          reason: `Conflicting evidence across notes: ${conflictIds.join(", ")}.`,
        },
        reason: `Conflicting evidence notes detected (${conflictIds.join(", ")}).`,
      };
    }
  }

  // Check quantity conservation if extracted quantities and expected total exist
  const expectedFromRow =
    options.row !== undefined && options.expectedTotalColumn !== undefined
      ? parseStrictNumber(options.row.cells[options.expectedTotalColumn])
      : null;
  const expectedTotal = validated.expectedTotalQuantity ?? expectedFromRow;

  if (
    validated.extractedQuantities !== undefined &&
    validated.extractedQuantities.length > 0 &&
    expectedTotal !== null &&
    expectedTotal !== undefined
  ) {
    const sum = validated.extractedQuantities.reduce((acc, q) => acc + q, 0);
    if (Math.abs(sum - expectedTotal) > 1e-6) {
      return {
        verified: false,
        proposal: {
          ...validated,
          abstained: true,
          reason: `Extracted quantity sum (${sum}) mismatches expected total (${expectedTotal}).`,
        },
        reason: `Quantity conservation check failed: ${sum} vs ${expectedTotal}.`,
      };
    }
  }

  return {
    verified: true,
    proposal: validated,
    reason: `Verified verbatim quote in ${matchedNote.evidenceId} and numeric constraints.`,
  };
}

export interface OpenAICompatibleConfig {
  readonly endpointUrl: string;
  readonly apiKey: string;
  readonly model: string;
  readonly timeoutMs?: number;
  readonly fetchFn?: FetchLike;
}

const OpenAIChatCompletionResponseSchema = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({
          content: z.string(),
        }),
      }),
    )
    .min(1),
  usage: z
    .object({
      prompt_tokens: z.number().int().nonnegative().optional(),
      completion_tokens: z.number().int().nonnegative().optional(),
    })
    .optional(),
});

const ModelPayloadSchema = z.object({
  evidenceId: z.string().min(1).optional(),
  proposedValues: z.record(z.string(), z.string()).default({}),
  quotedSpan: z.string().default(""),
  extractedQuantities: z.array(z.number().finite()).optional(),
  expectedTotalQuantity: z.number().finite().optional(),
  conflictingEvidenceIds: z.array(z.string().min(1)).optional(),
  abstained: z.boolean().default(false),
  reason: z.string().default(""),
});

function resolveChatCompletionsUrl(endpointUrl: string): string {
  const trimmed = endpointUrl.trim().replace(/\/+$/, "");
  if (trimmed.endsWith("/chat/completions") || trimmed.endsWith("/completions")) {
    return trimmed;
  }
  return `${trimmed}/chat/completions`;
}

function buildAbstainProposal(
  request: ExtractionRequest,
  reason: string,
): ExtractionProposal {
  const fallbackId =
    request.notes[0]?.evidenceId ?? parseEvidenceId(`ABSTAIN-${request.businessKey}`);
  return {
    evidenceId: fallbackId,
    businessKey: request.businessKey,
    mode: "live_llm",
    proposedValues: {},
    quotedSpan: "",
    abstained: true,
    reason,
  };
}

export class OpenAICompatibleExtractor implements EvidenceExtractor {
  public readonly mode = "live_llm" as const;
  private readonly endpointUrl: string;
  private readonly apiKey: string;
  private readonly model: string;
  private readonly timeoutMs: number;
  private readonly fetchFn: FetchLike | undefined;

  public constructor(config: OpenAICompatibleConfig) {
    this.endpointUrl = resolveChatCompletionsUrl(config.endpointUrl);
    this.apiKey = config.apiKey;
    this.model = config.model;
    this.timeoutMs = config.timeoutMs ?? 15_000;
    this.fetchFn = config.fetchFn;
  }

  public async extract(request: ExtractionRequest): Promise<ExtractionProposal> {
    if (request.notes.length === 0) {
      return buildAbstainProposal(request, "No evidence notes supplied for extraction.");
    }

    const activeFetch =
      this.fetchFn ?? (typeof fetch === "function" ? fetch : undefined);
    if (activeFetch === undefined) {
      return buildAbstainProposal(request, "Fetch API is unavailable in this runtime.");
    }

    const controller =
      typeof AbortController === "function" ? new AbortController() : undefined;
    let timeoutHandle: unknown = undefined;

    const systemPrompt =
      "Extract structured updates strictly from the provided evidence notes. " +
      "Respond ONLY with JSON matching {evidenceId, proposedValues, quotedSpan, extractedQuantities?, expectedTotalQuantity?, conflictingEvidenceIds?, abstained, reason}. " +
      "quotedSpan MUST be an exact verbatim substring from a note. If ambiguous, conflicting, or TBD, set abstained=true.";

    const userPayload = JSON.stringify({
      businessKey: request.businessKey,
      targetColumns: request.targetColumns,
      rowCells: request.row.cells,
      ...(request.expectedTotalQuantity !== undefined
        ? { expectedTotalQuantity: request.expectedTotalQuantity }
        : {}),
      notes: request.notes.map((n) => ({
        evidenceId: n.evidenceId,
        source: n.source,
        timestamp: n.timestamp,
        text: n.text,
      })),
    });

    try {
      const fetchPromise = activeFetch(this.endpointUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: this.model,
          temperature: 0,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPayload },
          ],
        }),
        ...(controller !== undefined ? { signal: controller.signal } : {}),
      });

      const timeoutPromise = new Promise<never>((_resolve, reject) => {
        timeoutHandle = setTimeout(() => {
          controller?.abort();
          reject(new Error(`Request timed out after ${this.timeoutMs}ms`));
        }, this.timeoutMs);
      });

      const response = await Promise.race([fetchPromise, timeoutPromise]);
      if (!response.ok) {
        return buildAbstainProposal(
          request,
          `Extractor HTTP error: status ${response.status}`,
        );
      }

      const rawJson: unknown = await response.json();
      const parsedResp = OpenAIChatCompletionResponseSchema.safeParse(rawJson);
      if (!parsedResp.success) {
        return buildAbstainProposal(
          request,
          `Invalid chat completion response shape: ${parsedResp.error.message}`,
        );
      }

      const contentText = parsedResp.data.choices[0]?.message.content ?? "";
      let parsedContentJson: unknown;
      try {
        parsedContentJson = JSON.parse(contentText);
      } catch {
        return buildAbstainProposal(request, "Model returned non-JSON message content.");
      }

      const payloadRes = ModelPayloadSchema.safeParse(parsedContentJson);
      if (!payloadRes.success) {
        return buildAbstainProposal(
          request,
          `Model JSON failed schema check: ${payloadRes.error.message}`,
        );
      }

      const p = payloadRes.data;
      const evidenceId =
        p.evidenceId ??
        request.notes[0]?.evidenceId ??
        parseEvidenceId(`LIVE-${request.businessKey}`);

      const inputTokens = parsedResp.data.usage?.prompt_tokens ?? 0;
      const outputTokens = parsedResp.data.usage?.completion_tokens ?? 0;
      const estimatedUsd = Number(
        ((inputTokens * 0.15 + outputTokens * 0.6) / 1_000_000).toFixed(6),
      );

      return parseExtractionProposal({
        evidenceId,
        businessKey: request.businessKey,
        mode: "live_llm",
        proposedValues: p.proposedValues,
        quotedSpan: p.quotedSpan,
        abstained: p.abstained,
        reason: p.reason,
        ...(p.extractedQuantities !== undefined
          ? { extractedQuantities: p.extractedQuantities }
          : {}),
        ...(p.expectedTotalQuantity !== undefined
          ? { expectedTotalQuantity: p.expectedTotalQuantity }
          : {}),
        ...(p.conflictingEvidenceIds !== undefined
          ? { conflictingEvidenceIds: p.conflictingEvidenceIds }
          : {}),
        ...(parsedResp.data.usage !== undefined
          ? { tokenUsage: { inputTokens, outputTokens, estimatedUsd } }
          : {}),
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Unknown fetch error";
      return buildAbstainProposal(request, `Live extraction failed safely: ${msg}`);
    } finally {
      if (timeoutHandle !== undefined) {
        clearTimeout(timeoutHandle);
      }
    }
  }
}

interface RecordedFixtureEntry {
  readonly evidenceId: string;
  readonly proposedValues: Readonly<Record<string, string>>;
  readonly quotedSpan: string;
  readonly extractedQuantities?: readonly number[];
  readonly expectedTotalQuantity?: number;
  readonly conflictingEvidenceIds?: readonly string[];
  readonly abstained: boolean;
  readonly reason: string;
}

const RECORDED_FIXTURE_ENTRIES: Readonly<Record<string, RecordedFixtureEntry>> = {
  "00001023": {
    evidenceId: "EV-301",
    proposedValues: {
      delivery_date: "2026-03-24",
      delay_days: "10",
    },
    quotedSpan:
      "We can still deliver the first 120 pieces on Friday 2026-03-20. The remaining 80 will follow on Tuesday 2026-03-24.",
    extractedQuantities: [120, 80],
    expectedTotalQuantity: 200,
    abstained: false,
    reason:
      "[recorded] Split delivery (120 + 80 = 200) resolves final delivery_date=2026-03-24 (delay_days=10).",
  },
  "00001024": {
    evidenceId: "EV-302",
    proposedValues: {
      delivery_date: "2026-03-20",
      delay_days: "5",
    },
    quotedSpan:
      "Partial lot of 180 units ships 2026-03-20. Balance of 90 units is delayed pending raw material.",
    extractedQuantities: [180, 90],
    expectedTotalQuantity: 300,
    abstained: false,
    reason:
      "[recorded] Proposed partial lot quantities (180 + 90 = 270) subject to deterministic 300-unit conservation check.",
  },
  "00001025": {
    evidenceId: "EV-304",
    proposedValues: {},
    quotedSpan:
      "Sales VP requested a commercial air-freight waiver instead; do not auto-escalate without executive sign-off.",
    conflictingEvidenceIds: ["EV-303", "EV-304"],
    abstained: true,
    reason:
      "[recorded] Conflicting evidence between EV-303 supplier confirmation and EV-304 executive waiver hold.",
  },
  "00001026": {
    evidenceId: "EV-305",
    proposedValues: {},
    quotedSpan: "See customer escalation log, schedule TBD by vendor.",
    abstained: true,
    reason: "[recorded] Delivery schedule is TBD by vendor; abstaining to human review.",
  },
  "00904303": {
    evidenceId: "EV-901",
    proposedValues: {
      credit_memo_applied: "1200.00",
      net_amount: "6000.00",
      audit_status: "FINANCE_REVIEW",
    },
    quotedSpan:
      "Issued credit memo CM-441 for 1200.00 against invoice 00904303; revised net payable is 6000.00.",
    extractedQuantities: [1200, 6000],
    expectedTotalQuantity: 7200,
    abstained: false,
    reason:
      "[recorded] Credit memo CM-441 (1200.00) plus revised net payable (6000.00) reconciles gross 7200.00; requires FINANCE_REVIEW.",
  },
  "00904304": {
    evidenceId: "EV-902",
    proposedValues: {},
    quotedSpan: "Hold pending tax-exemption certificate verification.",
    abstained: true,
    reason: "[recorded] Controller note requests hold pending tax-exemption certificate verification.",
  },
};

export class RecordedEvidenceExtractor implements EvidenceExtractor {
  public readonly mode = "recorded" as const;

  public async extract(request: ExtractionRequest): Promise<ExtractionProposal> {
    const recorded = RECORDED_FIXTURE_ENTRIES[request.businessKey];
    if (recorded === undefined) {
      const fallbackId =
        request.notes[0]?.evidenceId ?? parseEvidenceId(`REC-${request.businessKey}`);
      return {
        evidenceId: fallbackId,
        businessKey: request.businessKey,
        mode: "recorded",
        proposedValues: {},
        quotedSpan: "",
        abstained: true,
        reason: `[recorded] No recorded extraction fixture for business key "${request.businessKey}".`,
      };
    }

    return parseExtractionProposal({
      evidenceId: recorded.evidenceId,
      businessKey: request.businessKey,
      mode: "recorded",
      proposedValues: recorded.proposedValues,
      quotedSpan: recorded.quotedSpan,
      abstained: recorded.abstained,
      reason: recorded.reason,
      ...(recorded.extractedQuantities !== undefined
        ? { extractedQuantities: recorded.extractedQuantities }
        : {}),
      ...(recorded.expectedTotalQuantity !== undefined
        ? { expectedTotalQuantity: recorded.expectedTotalQuantity }
        : {}),
      ...(recorded.conflictingEvidenceIds !== undefined
        ? { conflictingEvidenceIds: recorded.conflictingEvidenceIds }
        : {}),
      tokenUsage: {
        inputTokens: 180,
        outputTokens: 48,
        estimatedUsd: 0.000056,
      },
    });
  }
}
