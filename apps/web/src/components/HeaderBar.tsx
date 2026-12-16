import { useState } from "react";
import { ArrowUpRight, Menu, X } from "lucide-react";

export const repo = "https://github.com/codercor/difftorule";
export const reportUrl = repo + "/blob/main/docs/benchmark-report.md";

export function HeaderBar({ overview }: { readonly overview: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const close = () => setExpanded(false);
  return (
    <header className="masthead" onKeyDown={event => {
      if (event.key === "Escape") {
        close();
        document.getElementById("menu-button")?.focus();
      }
    }}>
      <div className="wrap mast-row">
        <a className="brand" href="#overview" onClick={close}>
          <img src={import.meta.env.BASE_URL + "favicon.svg"} alt="" width="34" height="34" />
          DiffToRule
        </a>
        <nav className="site-links" id="navigation" data-expanded={expanded} aria-label="Main" onClick={close}>
          <a href="#overview" aria-current={overview ? "page" : undefined}>Overview</a>
          <a href="#workbench" aria-current={!overview ? "page" : undefined}>Workbench</a>
          <a href={reportUrl} target="_blank" rel="noreferrer">Benchmarks <ArrowUpRight size={14} /></a>
          <a href={repo + "#readme"} target="_blank" rel="noreferrer">Docs <ArrowUpRight size={14} /></a>
        </nav>
        <div className="mast-actions">
          <a href={repo} className="source" target="_blank" rel="noreferrer">GitHub <ArrowUpRight size={16} /></a>
          <button id="menu-button" type="button" onClick={() => setExpanded(!expanded)}
            aria-expanded={expanded} aria-label={expanded ? "Close navigation" : "Open navigation"} aria-controls="navigation">
            {expanded ? <X /> : <Menu />}
          </button>
        </div>
      </div>
    </header>
  );
}
