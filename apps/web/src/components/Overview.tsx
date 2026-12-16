import { useState, type KeyboardEvent } from "react";
import { ArrowDown, ArrowRight, ArrowUpRight, Check, Copy, FileUp, CalendarDays } from "lucide-react";
import type { CandidateId } from "difftorule-core";
import type { compareDays } from "../model/calendar";
import { repo, reportUrl } from "./HeaderBar";

type Comparisons = ReturnType<typeof compareDays>;
type Comparison = Comparisons[number];
const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const command = "npx difftorule demo bpi2019";

function Command() {
  const [feedback, setFeedback] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
      setFeedback("Copied");
    } catch {
      setFeedback("Select the command to copy it");
    }
    window.setTimeout(() => setFeedback(""), 2500);
  }
  return <div className="command">
    <code>{command}</code>
    <button aria-label="Copy CLI command" onClick={() => void copy()} title="Copy command">
      {feedback === "Copied" ? <Check size={16} /> : <Copy size={16} />}
    </button>
    <span role="status">{feedback}</span>
  </div>;
}

function Calendar({ comparison }: { readonly comparison: Comparison }) {
  const { days, errors } = comparison;
  const [index, setIndex] = useState<number | null>(null);
  const focus = index === null ? undefined : days[index];
  const detail = focus && [focus.date, focus.lines + " PO lines", focus.receipts + " receipts",
    focus.predicted + (focus.mismatch ? " (expected " + focus.expected + ")" : "")].join(" · ");
  function move(event: KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowUp: -31, ArrowDown: 31 }[event.key];
    if (!step) return;
    event.preventDefault();
    setIndex(Math.max(0, Math.min(days.length - 1, (index ?? 0) + step)));
  }
  return (
    <div className="plot">
      <div className="plot-heading">
        <h2><CalendarDays size={18} aria-hidden="true" /> Daily predictions</h2>
        <span>2018 / {days.length} days</span>
      </div>
      <div className="calendar" tabIndex={0} role="slider" aria-label="Inspect daily predictions"
        aria-valuemin={1} aria-valuemax={days.length} aria-valuenow={(index ?? 0) + 1}
        aria-valuetext={detail ?? "Use arrow keys to inspect dates"}
        onKeyDown={move} onFocus={() => setIndex(i => i ?? 0)} onBlur={() => setIndex(null)}
        onPointerLeave={event => { if (event.pointerType === "mouse") setIndex(null); }}>
        <div className="day-axis" aria-hidden="true">
          {[1, 5, 10, 15, 20, 25, 31].map(n => <span key={n} style={{ gridColumn: n + 1 }}>{String(n).padStart(2,"0")}</span>)}
        </div>
        {months.map((month, i) => (
          <div className="month" key={month} aria-hidden="true">
            <span>{month}</span>
            {days.map((day, n) => Number(day.date.slice(5, 7)) !== i + 1 ? null : (
              <i key={day.date} data-state={day.mismatch ? "error" : day.predicted.toLowerCase()}
                className={index === n ? "inspected" : ""}
                onPointerEnter={() => setIndex(n)} onPointerDown={() => setIndex(n)} />
            ))}
          </div>
        ))}
      </div>
      <div className="plot-key" aria-live="polite">
        {detail ? <span>{detail}</span> : <>
          <span><i data-state="normal" />Normal</span><span><i data-state="flag" />Flagged</span>
          <span><i data-state="error" />{errors} {errors === 1 ? "mismatch" : "mismatches"}</span>
        </>}
      </div>
    </div>
  );
}

export function Overview({ comparisons, onExplore, onUpload, error }: {
  readonly comparisons: Comparisons;
  readonly onExplore: (id: CandidateId) => void;
  readonly onUpload: () => void;
  readonly error: string | null;
}) {
  const [selected, setSelected] = useState(0);
  const active = comparisons[selected];
  return (
    <>
      <section className="hero hero--split" data-enter="" aria-labelledby="title">
        <div className="atmosphere" aria-hidden="true" data-fx="grain-gradient" data-fx-seed="19"
          data-fx-params='{"speed":0,"grainMotion":0,"grain":0.42,"tint":0.28}' />
        <div className="wrap hero__grid">
          <div className="hero__text">
            <p className="eyebrow">Spreadsheet rule discovery</p>
            <h1 id="title">Find the rule<br />behind the edits.</h1>
            <p className="hero__lead">Compare two versions of a spreadsheet. Find rules that fit past changes and test where they disagree on new rows.</p>
            <div className="btn-row">
              <button className="btn btn--primary" disabled={!active} onClick={() => active && onExplore(active.rule.id)}>
                Compare rules <ArrowRight size={18} />
              </button>
              <button className="btn btn--secondary" onClick={onUpload}><FileUp size={17} /> Import files</button>
            </div>
            <Command />
          </div>
          <div className="hero__media app-frame">
            {active ? <>
              <Calendar comparison={active} />
              <div className="choices">
                <div className="choice-head"><strong>Candidate rule</strong><span>Errors in 2018</span></div>
                {comparisons.map(({ rule, condition, errors }, i) => (
                  <button type="button" key={rule.id} aria-pressed={i === selected} onClick={() => setSelected(i)}>
                    <i aria-hidden="true" /><code>{condition}</code>
                    <span className={errors ? "error-count" : "no-errors"}>{errors}</span>
                  </button>
                ))}
              </div>
            </> : <p className="calendar-status" role="status">{error ?? "Comparing 365 days of purchase orders…"}</p>}
          </div>
        </div>
        <div className="wrap hero-foot">
          <a href="#case-study"><ArrowDown size={16} /> How the example works</a>
          <span>BPI Challenge 2019 <b>/</b> Illustrative policy</span>
        </div>
      </section>
      <section className="study" id="case-study" aria-labelledby="study-heading">
        <div className="wrap">
          <h2 id="study-heading" className="eyebrow">The purchase order example</h2>
          <div data-moment="word-highlight">
            <p className="mo-wh__text">Two rules agreed all through March. By December, one had made <strong>14 mistakes.</strong></p>
          </div>
          <div className="study-body">
            <div>
              <p>We used daily counts from BPI Challenge 2019 and added a policy for the example. Flag a day when at least ten purchase order lines are created.</p>
              <p>Three rules fit all 59 days in January and February. To separate them, DiffToRule asks whether ten lines and zero goods receipts should trigger a flag.</p>
            </div>
            <div>
              <table>
                <caption>Errors by rule</caption>
                <thead><tr><th>Condition</th><th>Mar</th><th>Apr to Dec</th></tr></thead>
                <tbody>{comparisons.map(({rule, condition, errors, march}) => (
                  <tr key={rule.id}><td><code>{condition}</code></td><td>{march}</td><td>{errors - march}</td></tr>
                ))}</tbody>
              </table>
              <a href={reportUrl} target="_blank" rel="noreferrer">Read the benchmark report <ArrowUpRight size={17} /></a>
            </div>
          </div>
        </div>
        <footer className="wrap"><span>DiffToRule</span>
          <a href={repo + "/blob/main/LICENSE"}>MIT license</a>
          <a href="https://www.npmjs.com/package/difftorule">npm</a>
          <a href={repo}>GitHub</a>
        </footer>
      </section>
    </>
  );
}
