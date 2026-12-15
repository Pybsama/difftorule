# Illustrative Operational Pack: Supplier Rescheduling

- **Type:** Illustrative operational scenario (authored to exercise all 3 lanes, dependency ordering, duplicate-key quarantine, and deterministic evidence checks).
- **Columns:** Key = `po_line_id` (leading-zero string IDs preserved), Targets = `supplier_code`, `delay_days`, `escalation_level`, `commercial_override`.
- **Expected Next-Cycle (`mar-raw.csv` + `mar-notes.csv`) Routing:**
  - `00001021`, `00001022`: Lane 1 (Deterministic code normalization & delay calculation, 0 tokens).
  - `00001023`: Lane 2 (Evidence-grounded AI extracts split shipment `120` on `2026-03-20` + `80` on `2026-03-24`, sum `200 == ordered_qty`, final date `2026-03-24` -> `delay_days = 10` -> `ESCALATE`, routed for confirmation per policy gate).
  - `00001024`: Lane 3 Human Review (Quantity mismatch: `180 + 90 = 270 != 300 ordered_qty`).
  - `00001025`: Lane 3 Human Review (Contradictory notes: confirmed shipment vs Sales VP air-freight waiver override).
  - `00001026`: Lane 3 Human Review (Incomplete evidence: `"schedule TBD"`).
  - `00001099` (×2): Quarantined duplicate composite key.
