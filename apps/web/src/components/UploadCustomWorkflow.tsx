import { useMemo, useState, type DragEvent } from "react";
import { INPUT_LIMITS, type EvidenceNote, type TableData } from "@difftorule/core";
import {
  readUploadedSpreadsheet,
  type ParsedXlsxSheet,
  type UploadedSpreadsheet,
} from "../utils/spreadsheet";
import type { EngineWorkerClient } from "../worker/client";
import type { ParsedScenarioBundle } from "../worker/protocol";

interface LoadedSlotState {
  readonly fileName: string;
  readonly spreadsheet: UploadedSpreadsheet;
  readonly selectedSheetName: string;
  readonly table: TableData;
}

export interface CustomRunPayload {
  readonly bundle: ParsedScenarioBundle;
  readonly keyColumns: readonly string[];
  readonly targetColumns: readonly string[];
  readonly predictorColumns: readonly string[];
}

interface UploadCustomWorkflowProps {
  readonly client: EngineWorkerClient;
  readonly onRunDiscovery: (payload: CustomRunPayload) => Promise<void>;
  readonly busy: boolean;
}

function getActiveSheet(
  spreadsheet: UploadedSpreadsheet,
  sheetName: string,
): ParsedXlsxSheet | null {
  if (spreadsheet.kind !== "xlsx") return null;
  return (
    spreadsheet.sheets.find((s) => s.name === sheetName) ??
    spreadsheet.sheets[0] ??
    null
  );
}

export function UploadCustomWorkflow({
  client,
  onRunDiscovery,
  busy,
}: UploadCustomWorkflowProps) {
  const [beforeSlot, setBeforeSlot] = useState<LoadedSlotState | null>(null);
  const [afterSlot, setAfterSlot] = useState<LoadedSlotState | null>(null);
  const [nextSlot, setNextSlot] = useState<LoadedSlotState | null>(null);
  const [notesFileName, setNotesFileName] = useState<string | null>(null);
  const [notes, setNotes] = useState<readonly EvidenceNote[]>([]);
  const [parseError, setParseError] = useState<string | null>(null);

  const [keyColumns, setKeyColumns] = useState<string[]>([]);
  const [targetColumns, setTargetColumns] = useState<string[]>([]);
  const [predictorColumns, setPredictorColumns] = useState<string[]>([]);

  const parseSlot = async (
    file: File,
    cycleId: string,
    setter: (slot: LoadedSlotState) => void,
    afterParse?: (table: TableData) => void,
  ): Promise<void> => {
    setParseError(null);
    try {
      const spreadsheet = await readUploadedSpreadsheet(file);
      let selectedSheetName = "";
      let table: TableData;

      if (spreadsheet.kind === "csv") {
        table = await client.parseTable({
          source: { format: "csv", csvText: spreadsheet.csvText },
          cycleId,
          epistemicTag: "observed",
        });
      } else {
        const firstSheet = spreadsheet.sheets[0];
        if (firstSheet === undefined) {
          throw new Error("Workbook has no sheets.");
        }
        selectedSheetName = firstSheet.name;
        table = await client.parseTable({
          source: {
            format: "rows",
            columns: firstSheet.columns,
            rows: firstSheet.rows,
          },
          cycleId,
          epistemicTag: "observed",
        });
      }

      setter({
        fileName: file.name,
        spreadsheet,
        selectedSheetName,
        table,
      });
      if (afterParse !== undefined) {
        afterParse(table);
      }
    } catch (err: unknown) {
      setParseError(err instanceof Error ? err.message : "Failed to parse spreadsheet.");
    }
  };

  const handleSheetChange = async (
    slot: LoadedSlotState,
    sheetName: string,
    cycleId: string,
    setter: (next: LoadedSlotState) => void,
    afterParse?: (table: TableData) => void,
  ): Promise<void> => {
    const sheet = getActiveSheet(slot.spreadsheet, sheetName);
    if (sheet === null) return;
    setParseError(null);
    try {
      const table = await client.parseTable({
        source: { format: "rows", columns: sheet.columns, rows: sheet.rows },
        cycleId,
        epistemicTag: "observed",
      });
      setter({
        ...slot,
        selectedSheetName: sheet.name,
        table,
      });
      if (afterParse !== undefined) {
        afterParse(table);
      }
    } catch (err: unknown) {
      setParseError(err instanceof Error ? err.message : "Failed to read selected sheet.");
    }
  };

  const suggestColumnDefaults = (beforeTable: TableData, afterTable: TableData | null): void => {
    const cols = afterTable?.columns ?? beforeTable.columns;
    if (cols.length === 0) return;

    const firstCol = cols[0];
    const nextKeys = firstCol !== undefined ? [String(firstCol)] : [];

    // Heuristic: pick columns present in after that differ or were added
    const beforeSet = new Set<string>(beforeTable.columns);
    const addedCols = cols.filter((c) => !beforeSet.has(c)).map(String);
    const lastCol = cols[cols.length - 1];
    const nextTargets =
      addedCols.length > 0
        ? addedCols.slice(0, INPUT_LIMITS.MAX_TARGET_COLUMNS)
        : lastCol !== undefined && !nextKeys.includes(String(lastCol))
          ? [String(lastCol)]
          : [];

    const nextPredictors = cols
      .map(String)
      .filter((c) => !nextKeys.includes(c) && !nextTargets.includes(c))
      .slice(0, INPUT_LIMITS.MAX_PREDICTOR_COLUMNS);

    setKeyColumns(nextKeys);
    setTargetColumns(nextTargets);
    setPredictorColumns(nextPredictors);
  };

  const handleNotesUpload = async (file: File): Promise<void> => {
    setParseError(null);
    try {
      const csvText = await file.text();
      const parsedNotes = await client.parseNotes({ csvText });
      setNotesFileName(file.name);
      setNotes(parsedNotes);
    } catch (err: unknown) {
      setParseError(err instanceof Error ? err.message : "Failed to parse notes CSV.");
    }
  };

  const availableColumns = useMemo(() => {
    if (afterSlot !== null) return afterSlot.table.columns.map(String);
    if (beforeSlot !== null) return beforeSlot.table.columns.map(String);
    return [];
  }, [afterSlot, beforeSlot]);

  const toggleColumn = (
    col: string,
    list: string[],
    maxCount: number,
    setter: (next: string[]) => void,
    disallowed: readonly string[] = [],
  ): void => {
    if (disallowed.includes(col)) return;
    if (list.includes(col)) {
      setter(list.filter((c) => c !== col));
      return;
    }
    if (list.length >= maxCount) return;
    setter([...list, col]);
  };

  const validationIssue = useMemo(() => {
    if (beforeSlot === null || afterSlot === null) {
      return "Upload both a Before (Raw) and After (Final) CSV/XLSX table to begin.";
    }
    if (keyColumns.length === 0) {
      return "Select at least 1 Key Column (up to 3).";
    }
    if (targetColumns.length === 0) {
      return "Select at least 1 Target Column (up to 3).";
    }
    if (predictorColumns.length === 0) {
      return "Select at least 1 Predictor Column (up to 8).";
    }
    const overlap = targetColumns.find((t) => keyColumns.includes(t));
    if (overlap !== undefined) {
      return `Column "${overlap}" cannot be both a Key and a Target.`;
    }
    return null;
  }, [afterSlot, beforeSlot, keyColumns, predictorColumns.length, targetColumns]);

  const handleDropFile = (
    event: DragEvent<HTMLDivElement>,
    onFile: (file: File) => void,
  ): void => {
    event.preventDefault();
    const file = event.dataTransfer.files[0];
    if (file !== undefined) {
      onFile(file);
    }
  };

  const handleRun = (): void => {
    if (beforeSlot === null || afterSlot === null || validationIssue !== null) return;
    const bundle: ParsedScenarioBundle = {
      trainCycles: [
        {
          cycleId: beforeSlot.table.cycleId,
          rawTable: beforeSlot.table,
          finalTable: afterSlot.table,
        },
      ],
      nextCycleRawTable: nextSlot?.table ?? beforeSlot.table,
      nextCycleNotes: notes,
    };

    void onRunDiscovery({
      bundle,
      keyColumns,
      targetColumns,
      predictorColumns,
    });
  };

  return (
    <section className="wb-panel" aria-labelledby="upload-title">
      <div className="wb-panel-header">
        <div className="wb-panel-title-group">
          <span className="wb-step-num">00</span>
          <div>
            <h2 id="upload-title" className="wb-panel-title">
              Upload Your Own CSV / XLSX — 100% Browser-Local
            </h2>
            <p className="wb-panel-subtitle">
              All files are parsed locally in your browser and processed inside the Web Worker.
              Nothing is uploaded to any server.
            </p>
          </div>
        </div>
        <span className="wb-local-pill">Zero Network Upload</span>
      </div>

      <div className="wb-panel-body">
        {parseError !== null && (
          <div className="wb-error-banner" role="alert">
            <span>{parseError}</span>
          </div>
        )}

        <div className="wb-upload-grid">
          <div
            className={`wb-dropzone${beforeSlot !== null ? " has-file" : ""}`}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) =>
              handleDropFile(e, (file) => {
                void parseSlot(file, "custom-train-1", setBeforeSlot, (t) =>
                  suggestColumnDefaults(t, afterSlot?.table ?? null),
                );
              })
            }
          >
            <strong>1. Before (Raw) CSV / XLSX *</strong>
            <input
              type="file"
              accept=".csv,.xlsx,.xlsm"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file !== undefined) {
                  void parseSlot(file, "custom-train-1", setBeforeSlot, (t) =>
                    suggestColumnDefaults(t, afterSlot?.table ?? null),
                  );
                }
              }}
            />
            {beforeSlot !== null && (
              <div style={{ fontSize: "12px" }}>
                <div className="mono">
                  {beforeSlot.fileName} · {beforeSlot.table.rows.length} rows ×{" "}
                  {beforeSlot.table.columns.length} cols
                </div>
                {beforeSlot.spreadsheet.kind === "xlsx" &&
                  beforeSlot.spreadsheet.sheets.length > 1 && (
                    <div style={{ marginTop: "6px" }}>
                      <label className="wb-field-label" htmlFor="before-sheet">
                        Sheet:
                      </label>{" "}
                      <select
                        id="before-sheet"
                        className="wb-select"
                        value={beforeSlot.selectedSheetName}
                        onChange={(e) => {
                          void handleSheetChange(
                            beforeSlot,
                            e.target.value,
                            "custom-train-1",
                            setBeforeSlot,
                            (t) => suggestColumnDefaults(t, afterSlot?.table ?? null),
                          );
                        }}
                      >
                        {beforeSlot.spreadsheet.sheets.map((s) => (
                          <option key={s.name} value={s.name}>
                            {s.name} ({s.rows.length} rows)
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
              </div>
            )}
          </div>

          <div
            className={`wb-dropzone${afterSlot !== null ? " has-file" : ""}`}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) =>
              handleDropFile(e, (file) => {
                void parseSlot(file, "custom-train-1", setAfterSlot, (t) => {
                  if (beforeSlot !== null) suggestColumnDefaults(beforeSlot.table, t);
                });
              })
            }
          >
            <strong>2. After (Final) CSV / XLSX *</strong>
            <input
              type="file"
              accept=".csv,.xlsx,.xlsm"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file !== undefined) {
                  void parseSlot(file, "custom-train-1", setAfterSlot, (t) => {
                    if (beforeSlot !== null) suggestColumnDefaults(beforeSlot.table, t);
                  });
                }
              }}
            />
            {afterSlot !== null && (
              <div style={{ fontSize: "12px" }}>
                <div className="mono">
                  {afterSlot.fileName} · {afterSlot.table.rows.length} rows ×{" "}
                  {afterSlot.table.columns.length} cols
                </div>
                {afterSlot.spreadsheet.kind === "xlsx" &&
                  afterSlot.spreadsheet.sheets.length > 1 && (
                    <div style={{ marginTop: "6px" }}>
                      <label className="wb-field-label" htmlFor="after-sheet">
                        Sheet:
                      </label>{" "}
                      <select
                        id="after-sheet"
                        className="wb-select"
                        value={afterSlot.selectedSheetName}
                        onChange={(e) => {
                          void handleSheetChange(
                            afterSlot,
                            e.target.value,
                            "custom-train-1",
                            setAfterSlot,
                            (t) => {
                              if (beforeSlot !== null) suggestColumnDefaults(beforeSlot.table, t);
                            },
                          );
                        }}
                      >
                        {afterSlot.spreadsheet.sheets.map((s) => (
                          <option key={s.name} value={s.name}>
                            {s.name} ({s.rows.length} rows)
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
              </div>
            )}
          </div>

          <div
            className={`wb-dropzone${nextSlot !== null ? " has-file" : ""}`}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) =>
              handleDropFile(e, (file) => {
                void parseSlot(file, "custom-next-cycle", setNextSlot);
              })
            }
          >
            <strong>3. Next-Cycle Raw CSV / XLSX (optional)</strong>
            <input
              type="file"
              accept=".csv,.xlsx,.xlsm"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file !== undefined) {
                  void parseSlot(file, "custom-next-cycle", setNextSlot);
                }
              }}
            />
            {nextSlot !== null ? (
              <div style={{ fontSize: "12px" }}>
                <div className="mono">
                  {nextSlot.fileName} · {nextSlot.table.rows.length} rows
                </div>
                {nextSlot.spreadsheet.kind === "xlsx" &&
                  nextSlot.spreadsheet.sheets.length > 1 && (
                    <div style={{ marginTop: "6px" }}>
                      <label className="wb-field-label" htmlFor="next-sheet">
                        Sheet:
                      </label>{" "}
                      <select
                        id="next-sheet"
                        className="wb-select"
                        value={nextSlot.selectedSheetName}
                        onChange={(e) => {
                          void handleSheetChange(
                            nextSlot,
                            e.target.value,
                            "custom-next-cycle",
                            setNextSlot,
                          );
                        }}
                      >
                        {nextSlot.spreadsheet.sheets.map((s) => (
                          <option key={s.name} value={s.name}>
                            {s.name} ({s.rows.length} rows)
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
              </div>
            ) : (
              <span style={{ fontSize: "12px", color: "var(--ink-secondary)" }}>
                Defaults to Before table if omitted.
              </span>
            )}
          </div>

          <div
            className={`wb-dropzone${notesFileName !== null ? " has-file" : ""}`}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) =>
              handleDropFile(e, (file) => {
                void handleNotesUpload(file);
              })
            }
          >
            <strong>4. Linked Notes CSV (optional)</strong>
            <input
              type="file"
              accept=".csv"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file !== undefined) {
                  void handleNotesUpload(file);
                }
              }}
            />
            {notesFileName !== null ? (
              <div className="mono" style={{ fontSize: "12px" }}>
                {notesFileName} · {notes.length} note(s)
              </div>
            ) : (
              <span style={{ fontSize: "12px", color: "var(--ink-secondary)" }}>
                Headers: <span className="mono">evidence_id, business_key, timestamp, source, text</span>
              </span>
            )}
          </div>
        </div>

        {availableColumns.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            <div>
              <div className="wb-field-label" style={{ marginBottom: "6px" }}>
                Key Columns ({keyColumns.length}/{INPUT_LIMITS.MAX_KEY_COLUMNS})
              </div>
              <div className="wb-chip-grid">
                {availableColumns.map((col) => {
                  const selected = keyColumns.includes(col);
                  return (
                    <button
                      key={`k-${col}`}
                      type="button"
                      className={`wb-col-chip${selected ? " is-selected" : ""}`}
                      onClick={() => {
                        toggleColumn(
                          col,
                          keyColumns,
                          INPUT_LIMITS.MAX_KEY_COLUMNS,
                          (next) => {
                            setKeyColumns(next);
                            setTargetColumns((prev) => prev.filter((t) => !next.includes(t)));
                          },
                        );
                      }}
                    >
                      {col}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="wb-field-label" style={{ marginBottom: "6px" }}>
                Target Columns ({targetColumns.length}/{INPUT_LIMITS.MAX_TARGET_COLUMNS})
              </div>
              <div className="wb-chip-grid">
                {availableColumns.map((col) => {
                  const selected = targetColumns.includes(col);
                  const isKey = keyColumns.includes(col);
                  return (
                    <button
                      key={`t-${col}`}
                      type="button"
                      disabled={isKey}
                      className={`wb-col-chip${selected ? " is-selected" : ""}`}
                      onClick={() =>
                        toggleColumn(
                          col,
                          targetColumns,
                          INPUT_LIMITS.MAX_TARGET_COLUMNS,
                          setTargetColumns,
                          keyColumns,
                        )
                      }
                    >
                      {col}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="wb-field-label" style={{ marginBottom: "6px" }}>
                Predictor Columns ({predictorColumns.length}/{INPUT_LIMITS.MAX_PREDICTOR_COLUMNS})
              </div>
              <div className="wb-chip-grid">
                {availableColumns.map((col) => {
                  const selected = predictorColumns.includes(col);
                  return (
                    <button
                      key={`p-${col}`}
                      type="button"
                      className={`wb-col-chip${selected ? " is-selected" : ""}`}
                      onClick={() =>
                        toggleColumn(
                          col,
                          predictorColumns,
                          INPUT_LIMITS.MAX_PREDICTOR_COLUMNS,
                          setPredictorColumns,
                        )
                      }
                    >
                      {col}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        <div className="wb-toolbar">
          <span style={{ fontSize: "12.5px", color: "var(--ink-secondary)" }}>
            {validationIssue ??
              `Ready: ${keyColumns.join("+")} → [${targetColumns.join(", ")}] using ${predictorColumns.length} predictor(s).`}
          </span>
          <button
            type="button"
            className="wb-btn wb-btn-primary"
            disabled={busy || validationIssue !== null}
            onClick={handleRun}
          >
            {busy ? "Running Local Discovery..." : "Run Local Discovery"}
          </button>
        </div>
      </div>
    </section>
  );
}
