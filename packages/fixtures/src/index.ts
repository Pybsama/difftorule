import { EMBEDDED_FIXTURES } from "./generated.js";

export type FixturePackId = "bpi2019" | "supplier-rescheduling" | "finance-reconciliation";

export interface FixturePackSpec {
  readonly id: FixturePackId;
  readonly title: string;
  readonly evidenceLabel: "Observed + Illustrative Policy" | "Illustrative Operational Pack";
  readonly description: string;
  readonly keyColumns: readonly string[];
  readonly predictorColumns: readonly string[];
  readonly targetColumns: readonly string[];
  readonly trainCycles: readonly {
    readonly cycleId: string;
    readonly label: string;
    readonly rawCsv: string;
    readonly finalCsv: string;
  }[];
  readonly holdoutCycle?: {
    readonly cycleId: string;
    readonly label: string;
    readonly rawCsv: string;
    readonly finalCsv: string;
  };
  readonly laterEvaluationCycle?: {
    readonly cycleId: string;
    readonly label: string;
    readonly rawCsv: string;
    readonly finalCsv: string;
  };
  readonly nextCycle: {
    readonly cycleId: string;
    readonly label: string;
    readonly rawCsv: string;
    readonly notesCsv?: string;
  };
}

export const FIXTURE_PACKS: Record<FixturePackId, FixturePackSpec> = {
  bpi2019: {
    id: "bpi2019",
    title: "BPI-2019 Holdout Trap",
    evidenceLabel: "Observed + Illustrative Policy",
    description:
      "Real 365-day BPI Challenge 2019 operational counts paired with an illustrative po_lines_created >= 10 flagging policy.",
    keyColumns: ["date"],
    predictorColumns: [
      "po_lines_created",
      "goods_received",
      "invoices_received",
      "invoices_cleared",
    ],
    targetColumns: ["high_volume_flag"],
    trainCycles: [
      {
        cycleId: "2018-01",
        label: "Jan 2018 (31 days)",
        rawCsv: EMBEDDED_FIXTURES.bpi2019.janRawCsv,
        finalCsv: EMBEDDED_FIXTURES.bpi2019.janFinalCsv,
      },
      {
        cycleId: "2018-02",
        label: "Feb 2018 (28 days)",
        rawCsv: EMBEDDED_FIXTURES.bpi2019.febRawCsv,
        finalCsv: EMBEDDED_FIXTURES.bpi2019.febFinalCsv,
      },
    ],
    holdoutCycle: {
      cycleId: "2018-03",
      label: "Mar 2018 Blind Holdout (31 days)",
      rawCsv: EMBEDDED_FIXTURES.bpi2019.marRawCsv,
      finalCsv: EMBEDDED_FIXTURES.bpi2019.marFinalCsv,
    },
    laterEvaluationCycle: {
      cycleId: "2018-04-12",
      label: "Apr-Dec 2018 Production Follow-Up (275 days)",
      rawCsv: EMBEDDED_FIXTURES.bpi2019.aprDecRawCsv,
      finalCsv: EMBEDDED_FIXTURES.bpi2019.aprDecFinalCsv,
    },
    nextCycle: {
      cycleId: "2018-04-12-run",
      label: "Apr-Dec 2018 Run",
      rawCsv: EMBEDDED_FIXTURES.bpi2019.aprDecRawCsv,
    },
  },
  "supplier-rescheduling": {
    id: "supplier-rescheduling",
    title: "Supplier Rescheduling (3-Lane)",
    evidenceLabel: "Illustrative Operational Pack",
    description:
      "Multi-column procurement rescheduling showing leading-zero key preservation, duplicate quarantine, email split-delivery extraction, and human governance.",
    keyColumns: ["po_line_id"],
    predictorColumns: ["supplier_code", "requested_date", "delivery_date", "ordered_qty", "delay_days"],
    targetColumns: ["supplier_code", "delay_days", "escalation_level"],
    trainCycles: [
      {
        cycleId: "2026-01",
        label: "Jan 2026 (8 PO lines)",
        rawCsv: EMBEDDED_FIXTURES.supplierRescheduling.janRawCsv,
        finalCsv: EMBEDDED_FIXTURES.supplierRescheduling.janFinalCsv,
      },
      {
        cycleId: "2026-02",
        label: "Feb 2026 (8 PO lines)",
        rawCsv: EMBEDDED_FIXTURES.supplierRescheduling.febRawCsv,
        finalCsv: EMBEDDED_FIXTURES.supplierRescheduling.febFinalCsv,
      },
    ],
    nextCycle: {
      cycleId: "2026-03",
      label: "Mar 2026 Raw + Supplier Emails",
      rawCsv: EMBEDDED_FIXTURES.supplierRescheduling.marRawCsv,
      notesCsv: EMBEDDED_FIXTURES.supplierRescheduling.marNotesCsv,
    },
  },
  "finance-reconciliation": {
    id: "finance-reconciliation",
    title: "Finance Close & Credit Memos",
    evidenceLabel: "Illustrative Operational Pack",
    description:
      "Cost-center normalization, threshold ambiguity at gross_amount = 5000, credit-memo evidence reconciliation, and tax-hold review.",
    keyColumns: ["invoice_id"],
    predictorColumns: ["cost_center", "gross_amount", "net_amount", "credit_memo_applied"],
    targetColumns: ["cost_center", "audit_status"],
    trainCycles: [
      {
        cycleId: "2026-01",
        label: "Jan Close",
        rawCsv: EMBEDDED_FIXTURES.financeReconciliation.janRawCsv,
        finalCsv: EMBEDDED_FIXTURES.financeReconciliation.janFinalCsv,
      },
      {
        cycleId: "2026-02",
        label: "Feb Close",
        rawCsv: EMBEDDED_FIXTURES.financeReconciliation.febRawCsv,
        finalCsv: EMBEDDED_FIXTURES.financeReconciliation.febFinalCsv,
      },
    ],
    nextCycle: {
      cycleId: "2026-03",
      label: "Mar Close + Controller Notes",
      rawCsv: EMBEDDED_FIXTURES.financeReconciliation.marRawCsv,
      notesCsv: EMBEDDED_FIXTURES.financeReconciliation.marNotesCsv,
    },
  },
};

export { EMBEDDED_FIXTURES };
