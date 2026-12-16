import { FileUp, Table2, Workflow, ListChecks, Download } from "lucide-react";
import type { ScenarioTabId } from "../model/workbench";

const scenarios = {
  bpi2019: ["Purchase orders", "BPI Challenge 2019 counts with an illustrative volume flag."],
  "supplier-rescheduling": ["Supplier deliveries", "Synthetic orders and delivery notes. Check split quantities and conflicting dates."],
  "finance-reconciliation": ["Invoice review", "Synthetic invoices and credit memos. Test the threshold for a finance review."],
  custom: ["Your files", "Compare the original file with the edited version. Discovery runs in your browser."],
};
const stages = [
  ["files", "Files", FileUp], ["data", "Data", Table2], ["rules", "Rules", Workflow],
  ["decisions", "Decisions", ListChecks], ["export", "Export", Download],
] as const;
export type Stage = typeof stages[number][0];

export function WorkbenchNav({ activeTab, onSelect, stage, onStage, ready, busy }: {
  readonly activeTab: ScenarioTabId;
  readonly onSelect: (tab: ScenarioTabId) => void;
  readonly stage: Stage;
  readonly onStage: (stage: Stage) => void;
  readonly ready: boolean;
  readonly busy: boolean;
}) {
  return <>
    <div className="work-title">
      <div><h1>{scenarios[activeTab][0]}</h1><p>{scenarios[activeTab][1]}</p></div>
      <label>Dataset
        <select value={activeTab} onChange={e => {
          const value = e.currentTarget.value;
          if (value === "bpi2019" || value === "supplier-rescheduling" || value === "finance-reconciliation" || value === "custom") onSelect(value);
        }}>
          {Object.entries(scenarios).map(([key, [label]]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>
    </div>
    <nav className="stages" aria-label="Analysis views">
      {stages.map(([key, label, Icon]) => key === "files" && activeTab !== "custom" ? null :
        <button key={key} type="button" disabled={key !== "files" && !ready}
          onClick={() => onStage(key)} aria-current={stage === key ? "step" : undefined}>
          <Icon size={17} aria-hidden="true" />{label}
        </button>)}
      <span role="status">{busy ? "Computing…" : ""}</span>
    </nav>
  </>;
}
