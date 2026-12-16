import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  INPUT_LIMITS, alignTables, encodeCompositeKey, normalizeSapIbpPlanningView,
  parseCsvTable, validateSelectionContract,
} from "../src/index.js";

const csvText = readFileSync(new URL("../../fixtures/sap-ibp/planning-view.csv", import.meta.url), "utf8");
const dimensions = ["Material ID", "Location ID"];
const base = {
  dimensionColumns: dimensions, cycleId: "plan-1", epistemicTag: "illustrative",
} as const;

describe("SAP IBP planning view", () => {
  it("unrolls the sample to a flat table equivalent to parseCsvTable, preserving blanks and zeros", () => {
    const table = normalizeSapIbpPlanningView({ ...base, csvText: "\uFEFF" + csvText });
    expect(table).toEqual(parseCsvTable({
      cycleId: base.cycleId, epistemicTag: base.epistemicTag,
      csvText: [
        "Material ID;Location ID;period;value",
        "00001001;PL01;2026/01;120,50", "00001001;PL01;2026/02;0", "00001001;PL01;2026/03;135,00",
        "00001002;PL02;2026/01;92,00", "00001002;PL02;2026/02;", "00001002;PL02;2026/03;98,75",
      ].join("\n"),
    }));
    const { keys } = validateSelectionContract({ table, keyColumns: [...dimensions, "period"] });
    const aligned = alignTables({ rawTable: table, finalTable: table, keyColumns: keys });
    expect(aligned.quarantined).toEqual([]);
    expect(aligned.matched).toHaveLength(6);
    expect(aligned.matched[0]?.key).toBe(encodeCompositeKey(["00001001", "PL01", "2026/01"]));
    expect(aligned.matched[0]?.key).toBe("00001001|PL01|2026%2F01");
    expect(aligned.matched[1]?.key).toBe("00001001|PL01|2026%2F02");
  });

  it("accepts comma CSV and decoded workbook rows, with a quoted dimension and date headers", () => {
    const csv = 'Planning View\nArea,TEST\nMaterial ID,Location ID,2026-01-01,2026-02-01\n0007,"A,B",12,';
    const sheetRows = [["Planning View"], ["Area", "TEST"],
      [...dimensions, new Date("2026-01-01"), new Date("2026-02-01")],
      ["0007", "A,B", 12, null]];
    const table = normalizeSapIbpPlanningView({ ...base, sheetRows });
    expect(table).toEqual(normalizeSapIbpPlanningView({ ...base, csvText: csv }));
    expect(table.rows[1]?.cells).toMatchObject({ "Material ID": "0007", period: "2026-02-01", value: "" });
  });

  it("keeps repeated and missing identifiers for downstream quarantine", () => {
    const table = normalizeSapIbpPlanningView({ ...base, csvText:
      "Material ID;Location ID;W1\n001;A;2\n001;A;3\n;B;4" });
    const { keys } = validateSelectionContract({ table, keyColumns: [...dimensions, "period"] });
    const aligned = alignTables({ rawTable: table, finalTable: table, keyColumns: keys });
    expect(aligned.matched).toHaveLength(0);
    expect(aligned.quarantined.map(event => event.kind).sort()).toEqual(["duplicate_key", "missing_key", "missing_key"]);
  });

  it("rejects missing, repeated or empty period headers, reserved names and ragged data", () => {
    const parse = (text: string) => normalizeSapIbpPlanningView({ ...base, csvText: text });
    expect(() => parse("x;y;2026")).toThrow(/header not found/);
    expect(() => parse("Material ID;Location ID")).toThrow(/Missing .*period/);
    expect(() => parse("Material ID;Location ID;P1; P1")).toThrow(/duplicate .*period/);
    expect(() => parse("Material ID;Location ID;P1;")).toThrow(/Blank/);
    expect(() => parse("Material ID;Location ID;P1\n001;A")).toThrow(/expected 3/);
    expect(() => normalizeSapIbpPlanningView({ ...base, csvText, dimensionColumns: ["period"] })).toThrow(/reserved/);
  });

  it("bounds the expanded row count before creating the full result", () => {
    const count = INPUT_LIMITS.MAX_ROWS / 2 + 1;
    expect(() => normalizeSapIbpPlanningView({ ...base,
      csvText: "Material ID;Location ID;W1;W2\n" + "001;A;1;2\n".repeat(count),
    })).toThrow(/exceeds limit/);
  });
});
