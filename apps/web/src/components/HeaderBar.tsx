import type { ScenarioTabId } from "../model/workbench";

interface HeaderBarProps {
  readonly activeTab: ScenarioTabId;
  readonly onSelectTab: (tab: ScenarioTabId) => void;
  readonly workerBusy: boolean;
}

interface TabDef {
  readonly id: ScenarioTabId;
  readonly label: string;
  readonly badge?: string;
}

const SCENARIO_TABS: readonly TabDef[] = [
  { id: "bpi2019", label: "BPI-2019 Holdout Trap" },
  { id: "supplier-rescheduling", label: "Supplier Rescheduling (3-Lane)" },
  { id: "finance-reconciliation", label: "Finance Close & Credit Memos" },
  { id: "custom", label: "+ Upload Your Own CSV / XLSX", badge: "100% Browser-Local" },
];

export function HeaderBar({
  activeTab,
  onSelectTab,
  workerBusy,
}: HeaderBarProps) {
  return (
    <header className="wb-header">
      <div className="wb-header-inner">
        <div className="wb-brand-row">
          <div className="wb-brand-left">
            <span className="wb-brand-mark">
              <span className="wb-brand-square" aria-hidden="true">
                ΔR
              </span>
              DiffToRule
            </span>
            <span className="wb-tagline">
              Turn historical spreadsheet edits into governed workflows
            </span>
          </div>
          <div className="wb-runtime-badge">
            <span className="mono">{workerBusy ? "WORKER: COMPUTING" : "WORKER: READY"}</span>
            <span>·</span>
            <span>Zero-login · Off-main-thread</span>
          </div>
        </div>

        <nav className="wb-tabs" aria-label="Scenario Switcher">
          {SCENARIO_TABS.map((tab) => {
            const isActive = tab.id === activeTab;
            return (
              <button
                key={tab.id}
                type="button"
                className={`wb-tab${isActive ? " is-active" : ""}`}
                onClick={() => onSelectTab(tab.id)}
              >
                <span>{tab.label}</span>
                {tab.badge !== undefined && (
                  <span className="wb-local-pill">{tab.badge}</span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="wb-legend-bar">
        <div className="wb-legend-inner">
          <span className="wb-legend-title">Epistemic Legend</span>
          <span className="wb-legend-item">
            <span className="wb-tag wb-tag-observed">Observed</span>
            <span>Public BPI-2019 event counts</span>
          </span>
          <span className="wb-legend-item">
            <span className="wb-tag wb-tag-illustrative">Illustrative</span>
            <span>Synthesized operational policy</span>
          </span>
          <span className="wb-legend-item">
            <span className="wb-tag wb-tag-measured">Measured</span>
            <span>Engine scan &amp; blind holdout</span>
          </span>
          <span className="wb-legend-item">
            <span className="wb-tag wb-tag-recorded">Recorded Example</span>
            <span>Deterministic fixture extraction</span>
          </span>
          <span className="wb-legend-item">
            <span className="wb-tag wb-tag-live">Live Model</span>
            <span>BYO OpenAI-compatible run</span>
          </span>
        </div>
      </div>
    </header>
  );
}
