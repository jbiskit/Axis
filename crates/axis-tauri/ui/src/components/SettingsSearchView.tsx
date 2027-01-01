import { useState, type ComponentProps } from "react";
import type { SettingUsageLookup } from "../hooks/useSettingUsage";
import { summarizeAssignmentDraft } from "../lib/assignmentSummary";
import { popOutObject } from "../lib/popout";
import type { CatalogSettingDetail } from "../types/inventory";
import { SettingPicker } from "./workbench/SettingPicker";

type Props = ComponentProps<typeof SettingPicker> & {
  usage: SettingUsageLookup;
  detail: CatalogSettingDetail | null;
  indexHint: string;
};

export function SettingsSearchView({ detail, indexHint, ...picker }: Props) {
  const { usage, selectedId } = picker;
  const [openError, setOpenError] = useState("");
  const match = selectedId ? usage.byDefinition.get(selectedId) : undefined;
  const incomplete = usage.index?.truncated || !!usage.index?.warnings.length;
  const labels = new Map(detail?.options.map(option => [option.itemId, option.displayName]));

  return (
    <>
      <aside className="catalog-pane">
        <div className="catalog-pane-head">
          <h3>Where configured</h3>
          <span className="muted">
            {usage.loading ? "Checking tenant policies…" : usage.index
              ? `${usage.index.policies.length} policies with settings`
              : "Tenant usage unavailable"}
          </span>
        </div>
        <div className="catalog-pane-body stack" style={{ padding: "0.75rem", overflowWrap: "anywhere" }}>
          {usage.error && <div role="alert" className="axis-alert axis-alert-danger">
            {usage.index && "Refresh failed. Showing previously loaded policies. "}{usage.error}
          </div>}
          {openError && <div role="alert" className="axis-alert axis-alert-danger">{openError}</div>}
          {incomplete && <details>
            <summary>Tenant results may be incomplete</summary>
            {usage.index?.truncated && <p>Only the first 2,000 policies were checked.</p>}
            {usage.index?.warnings.map((warning, index) => <p key={index}>{warning}</p>)}
          </details>}
          {!selectedId ? <p className="muted">Select a setting to see policies using the same Graph definition.</p>
            : !match && usage.index && !usage.loading && !usage.error &&
              <p>No matching definition in the policies checked.</p>}
          {match?.conflict && <strong className="axis-pill axis-pill-warning">Values differ</strong>}
          {match?.usages.map(({ policyId, values }) => {
            const policy = usage.policiesById.get(policyId);
            return (
              <section className="stack" key={policyId} style={{ gap: "0.35rem" }}>
                <button type="button" className="axis-link" style={{ textAlign: "left", whiteSpace: "normal" }}
                  title="Open policy in a separate inspector"
                  onClick={() => {
                    setOpenError("");
                    void popOutObject("configurationPolicy", policyId, policy?.name).catch(err => setOpenError(String(err)));
                  }}>
                  {policy?.name ?? policyId}
                </button>
                <strong>{values.map(value => labels.get(value) || value).join(", ") || "Configured"}</strong>
                <span className="muted">{!policy?.assignmentsLoaded ? "Assignments unavailable"
                  : policy.assignments.map(draft => summarizeAssignmentDraft(draft)).join(" · ") || "Unassigned"}</span>
              </section>
            );
          })}
        </div>
      </aside>
      <section className="catalog-pane">
        <div className="catalog-pane-head">
          <h3>Settings Catalog{indexHint}</h3>
        </div>
        <div className="catalog-pane-body">
          <SettingPicker {...picker} autoFocus />
        </div>
      </section>
    </>
  );
}
