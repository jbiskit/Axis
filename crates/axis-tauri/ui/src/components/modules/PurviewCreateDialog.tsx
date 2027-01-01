import { useState } from "react";
import { useInventory } from "../../hooks/useInventory";
import { useMdoCatalog } from "../../lib/defender/mdoCatalog";
import type { ReviewKind } from "../../lib/tauri";
import { ToggleSet } from "../ui/PurviewFields";
import { MdoParamField } from "../workbench/DefenderPolicyEditor";
import { Modal, useCreateRun } from "./DefenderCreateDialog";
import { asRecord, loaderFor, type ReviewHelpers } from "./ReviewWorkbench";

type Row = Record<string, unknown>;

/** What a blank object needs before New- accepts it; everything else is set in the inspector afterwards. */
const CREATE_FIELDS: Record<string, string[]> = {
  "purview:dlp": ["Mode", "Comment"],
  "purview:label": ["DisplayName", "Tooltip", "ContentType"],
  "purview:labelPolicy": ["Labels", "ExchangeLocation", "ModernGroupLocation", "Comment"],
  "purview:adaptiveScope": ["LocationType", "RawQuery", "Comment"],
  "purview:collection": ["Mode", "ScenarioConfig", "Locations", "Comment"],
};
/** New DLP policies start in test mode, as in the portal. */
const BLANK: Record<string, Row> = {
  "purview:dlp": { Mode: "TestWithoutNotifications" },
  "purview:collection": { Mode: "Enable" },
};

/** New Purview object: Blank (not insider risk, which has no published reference) or a copy of one in this tenant. */
export function PurviewCreateDialog({
  kind,
  title,
  helpers,
  onClose,
}: {
  kind: string;
  title: string;
  helpers: ReviewHelpers;
  onClose: () => void;
}) {
  const entry = useMdoCatalog()?.[kind];
  const existing = useInventory(loaderFor(kind as ReviewKind), true, true).items.filter((row) => typeof row.id === "string");
  const labelRows = useInventory(loaderFor("purview:label"), kind.startsWith("purview:label"), true).items;
  const blankable = kind !== "purview:insiderRisk";
  const [name, setName] = useState("");
  const [start, setStart] = useState(blankable ? "blank" : "");
  const [settings, setSettings] = useState<Row>(BLANK[kind] ?? {});
  const [labelKind, setLabelKind] = useState<"label" | "group" | "sublabel">("label");
  const [parent, setParent] = useState("");
  const run = useCreateRun(kind, helpers, onClose);
  const source = existing.find((row) => `copy:${row.id}` === start);
  const groups = labelRows.filter((row) => row.IsLabelGroup === true);
  const publishable = labelRows.filter((row) => row.IsLabelGroup !== true);

  function row(): Row {
    const newName = name.trim();
    if (source) {
      const copy: Row = { ...source, Name: newName };
      const from = String(source.Name ?? "");
      // DLP rule names are unique across the tenant, so the copy's rules take the new policy's name.
      if (Array.isArray(source.rules)) {
        copy.rules = source.rules.map((rule) => {
          const ruleName = String(asRecord(rule).Name ?? "");
          return { ...asRecord(rule), Name: from && ruleName.startsWith(from) ? newName + ruleName.slice(from.length) : `${newName} - ${ruleName}` };
        });
      }
      if (kind === "purview:label") copy.DisplayName = newName;
      return copy;
    }
    const created: Row = { ...settings, Name: newName };
    if (kind === "purview:label" && labelKind === "group") created.IsLabelGroup = true;
    if (kind === "purview:label" && labelKind === "sublabel") created.ParentName = parent;
    return created;
  }

  const ready = name.trim() !== "" && start !== "" && !(kind === "purview:label" && !source && labelKind === "sublabel" && !parent);
  const fields = (CREATE_FIELDS[kind] ?? []).filter((field) => entry?.params[field]);
  return (
    <Modal
      kicker="New"
      draft={[name, start, settings, labelKind, parent]}
      title={title}
      busy={run.busy}
      error={run.error}
      onClose={onClose}
      footer={
        <button type="button" className="axis-btn axis-btn-primary" disabled={run.busy || !ready} onClick={() => void run.plan([row()])}>
          {run.busy ? "Checking…" : "Review"}
        </button>
      }
    >
      <label className="device-field">
        Name
        <input className="axis-input" autoFocus maxLength={entry?.nameMaxLength} value={name} onChange={(event) => setName(event.target.value)} />
      </label>
      <label className="device-field">
        Start from
        <select className="axis-input" value={start} onChange={(event) => setStart(event.target.value)}>
          {blankable ? <option value="blank">Blank</option> : <option value="">Choose a policy to copy</option>}
          {existing.map((item) => (
            <option key={String(item.id)} value={`copy:${String(item.id)}`}>
              Copy of {String(item.DisplayName ?? item.Name ?? item.id)}
            </option>
          ))}
        </select>
      </label>
      {kind === "purview:insiderRisk" ? (
        <p className="muted" style={{ margin: 0 }}>
          The copy has the same template, indicators, triggers and users, and starts turned off.
        </p>
      ) : null}
      {source || !entry ? null : (
        <>
          {kind === "purview:label" ? (
            <>
              <label className="device-field">
                Create
                <select className="axis-input" value={labelKind} onChange={(event) => setLabelKind(event.target.value as typeof labelKind)}>
                  <option value="label">Label</option>
                  <option value="group">Label group (holds sublabels; can't be published)</option>
                  <option value="sublabel">Sublabel in a label group</option>
                </select>
              </label>
              {labelKind === "sublabel" ? (
                <label className="device-field">
                  Label group
                  <select className="axis-input" value={parent} onChange={(event) => setParent(event.target.value)}>
                    <option value="">Choose a label group</option>
                    {groups.map((group) => (
                      <option key={String(group.id)} value={String(group.Name)}>
                        {String(group.DisplayName ?? group.Name)}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
            </>
          ) : null}
          <div className="mdo-fields">
            {fields.map((field) =>
              field === "Labels" ? (
                <div key={field} className="mdo-field">
                  <span className="mdo-field-label">Labels to publish</span>
                  <ToggleSet
                    options={publishable.map((label) => String(label.Name))}
                    names={Object.fromEntries(publishable.map((label) => [String(label.Name), String(label.DisplayName ?? label.Name)]))}
                    value={settings.Labels}
                    disabled={false}
                    onChange={(next) => setSettings((current) => ({ ...current, Labels: next }))}
                  />
                </div>
              ) : (
                <MdoParamField
                  key={field}
                  name={field}
                  param={entry.params[field]}
                  value={settings[field]}
                  cmdlet={entry.createCmdlet ?? entry.cmdlet}
                  disabled={false}
                  quarantineTags={[]}
                  onChange={(next) => setSettings((current) => ({ ...current, [field]: next }))}
                />
              ),
            )}
          </div>
        </>
      )}
      {run.dialog}
    </Modal>
  );
}
