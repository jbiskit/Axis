import { useEffect, useState } from "react";
import type { Assessment } from "../../lib/assessment";
import { isFinding } from "../../lib/assessmentFindings";
import { allChecksKey } from "./useAssessmentEvidence";

export type AssessmentView = "Assessment" | "Explore" | "Findings";
const sections: AssessmentView[] = ["Assessment", "Explore", "Findings"];

export function isAssessmentView(view: string): view is AssessmentView {
  return sections.some(name => name === view);
}

export function needsAttention(row: Assessment) {
  return isFinding(row) || row.outcome === "Verify evidence" ||
    row.outcome === "Unable to assess" || row.outcome === "Manual evidence";
}

// Keep the criteria that led to a record or report, including when returning to a saved profile.
export function useAssessmentViews(page: string, initial: string, directRecord = false) {
  const [last, setLast] = useState<AssessmentView>(directRecord ? "Explore" : "Assessment");
  const view = isAssessmentView(page) ? page : last;
  const [profile, setProfile] = useState({ criteria: initial, check: "" });
  const [explore, setExplore] = useState({ criteria: allChecksKey, check: "" });
  const [findings, setFindings] = useState({ criteria: initial, check: "" });
  const [summary, setSummary] = useState(false);
  const source = view === "Explore" ? explore : view === "Findings" ? findings : profile;
  useEffect(() => {
    setLast(view);
    if (view !== "Findings") setFindings({ criteria: source.criteria, check: "" });
  }, [view, source.criteria]);
  const setSource = view === "Explore" ? setExplore : view === "Findings" ? setFindings : setProfile;
  return { view, source, setProfile, summary: view === "Explore" && summary, setSummary,
    choose: (criteria: string, check: string) => setSource({ criteria, check }) };
}

export function AssessmentViews({ view, change, count }: {
  view: AssessmentView; change: (view: AssessmentView) => void; count: number;
}) {
  return <div className="assessment-views" role="group" aria-label="Assessment views">
    {sections.map(name => <button type="button" key={name} aria-current={view === name ? "page" : undefined}
      className="axis-btn" onClick={() => change(name)}>
      {name === "Assessment" ? "Assessments" : name}
      {name === "Findings" && count > 0 && <small>{count}</small>}
    </button>)}
  </div>;
}
