import { useEffect, useMemo, useRef, useState } from "react";
import { useInventory } from "../../hooks/useInventory";
import { navigate } from "../../lib/route";
import { requestObjectRefresh } from "../../lib/inspectorCache";
import { createConditionalAccessPolicy, fetchSignedInUser, saveTextFile, updateConditionalAccessPolicy } from "../../lib/tauri";
import { FilePickButton } from "../ui/FilePickButton";
import { PageHeader, Panel, PanelHead } from "../ui/PageChrome";
import { SelectCheckbox, useCheckedIds } from "../workbench/PolicyBulkAssign";
import { CaPolicyWizard, parsePolicies, templatePolicy } from "./CaPolicyBuilder";
import { policyLink } from "./EntraWorkspace";
import { asRecord, loaderFor, rowTitle, type ReviewRow } from "./ReviewWorkbench";
import "../../styles/ca-viewer.css";

type Policy = Record<string, unknown>;
/** `targetId` marks an edit of an existing tenant policy (PATCH); `original` is its body as loaded, for the change list. */
type Draft = {
  key: string;
  source: string;
  policy: Policy;
  targetId?: string;
  original?: Policy;
  status?: "creating" | "created" | "error";
  message?: string;
  created?: Policy;
};
type StateMode = "enabledForReportingButNotEnforced" | "disabled" | "source";

const READ_ONLY = ["id", "createdDateTime", "modifiedDateTime", "deletedDateTime", "templateId", "partialEnablementStrategy"];
const GUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const IS_GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const BLANK: Policy = {
  displayName: "New policy",
  state: "enabledForReportingButNotEnforced",
  conditions: {
    clientAppTypes: ["all"],
    users: { includeUsers: ["None"] },
    applications: { includeApplications: ["None"] },
  },
  grantControls: { operator: "OR", builtInControls: ["mfa"] },
};

/** Drop Graph annotations (`@odata.context` etc.) and null (unset) properties at every level; `@odata.type` stays. */
function clean(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(clean);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key, child]) => child !== null && (!key.includes("@odata") || key === "@odata.type"))
      .map(([key, child]) => [key, clean(child)]),
  );
}

const USER_KEYWORDS = new Set(["All", "None", "GuestsOrExternalUsers"]);
const USER_LISTS = ["includeUsers", "excludeUsers", "includeGroups", "excludeGroups", "includeRoles", "excludeRoles"];

/** The exact body POSTed for a draft. */
function createBody(policy: Policy, mode: StateMode): Policy {
  const body = clean(policy) as Policy;
  for (const key of READ_ONLY) delete body[key];
  const grant = asRecord(body.grantControls);
  const strength = asRecord(grant.authenticationStrength);
  // Exports carry the whole strength object; create only takes its id.
  if (strength.id) body.grantControls = { ...grant, authenticationStrength: { id: strength.id } };
  const conditions = asRecord(body.conditions);
  const users = asRecord(conditions.users);
  // Drop template placeholders and other text that isn't an object id or keyword.
  for (const key of USER_LISTS) {
    if (Array.isArray(users[key])) users[key] = (users[key] as unknown[]).filter((id) => typeof id === "string" && (USER_KEYWORDS.has(id) || IS_GUID.test(id)));
  }
  if (mode !== "source") body.state = mode;
  return body;
}

const STATE_TEXT: Record<string, string> = { enabled: "On", enabledForReportingButNotEnforced: "Report-only", disabled: "Off" };
let nextKey = 0;
const draftOf = (source: string, policy: Policy): Draft => ({ key: `draft-${nextKey++}`, source, policy });
const editDraftOf = (row: ReviewRow): Draft => {
  const policy = structuredClone(row) as Policy;
  return { ...draftOf("Existing policy", policy), targetId: String(row.id), original: createBody(policy, "source") };
};
/** Body sent for a draft: edits keep their own state, new policies use the "Create as" choice. */
function bodyFor(draft: Draft, mode: StateMode): Policy {
  if (!draft.targetId) return createBody(draft.policy, mode);
  const body = createBody(draft.policy, "source");
  // createBody drops nulls; an edit must send them so a cleared control or condition is removed, not left as it was.
  // Only fields that had a value before: Graph's always-null preview fields stay out of the request.
  const original = draft.original ?? {};
  for (const key of ["grantControls", "sessionControls"]) if (original[key] && body[key] === undefined) body[key] = null;
  const before = asRecord(original.conditions);
  const sent = asRecord(body.conditions);
  for (const key of Object.keys(before)) if (sent[key] === undefined) sent[key] = null;
  return body;
}
const SECTION_LABEL: Record<string, string> = {
  displayName: "name",
  state: "state",
  conditions: "conditions",
  grantControls: "grant controls",
  sessionControls: "session controls",
};
/** Top-level sections an edit changes, e.g. ["state Report-only → On", "conditions"]. */
function changesOf(draft: Draft): string[] {
  if (!draft.original) return [];
  const body = createBody(draft.policy, "source");
  return Object.keys(SECTION_LABEL)
    .filter((key) => JSON.stringify(body[key] ?? null) !== JSON.stringify(draft.original?.[key] ?? null))
    .map((key) =>
      key === "state" ? `state ${STATE_TEXT[String(draft.original?.state)] ?? "?"} → ${STATE_TEXT[String(body.state)] ?? "?"}` : SECTION_LABEL[key],
    );
}

const WIZARD_PATH = "/entra/conditional-access/new";

/** `?edit={id}` opens the wizard on that policy; `?bulk=1` shows import, templates and the drafts table. */
export function CaCreateView({ signedIn, search }: { signedIn: boolean; search: URLSearchParams }) {
  const editId = search.get("edit") ?? "";
  const bulk = search.get("bulk") === "1";
  const policies = useInventory(loaderFor("conditionalAccessPolicy"), signedIn, signedIn);
  const templates = useInventory(loaderFor("caTemplate"), signedIn && bulk, signedIn && bulk);
  const [tab, setTab] = useState<"existing" | "import" | "template">("existing");
  const [builder, setBuilder] = useState<{ key: string | null; policy: Policy; nonce: number }>(() => ({ key: null, policy: structuredClone(BLANK), nonce: 0 }));
  /** A new nonce remounts the wizard, so it starts again at Basics. */
  const openBuilder = (key: string | null, policy: Policy) => setBuilder({ key, policy, nonce: nextKey++ });
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [mode, setMode] = useState<StateMode>("enabledForReportingButNotEnforced");
  const [paste, setPaste] = useState("");
  const [templateQuery, setTemplateQuery] = useState("");
  const [editing, setEditing] = useState<{ key: string; text: string; error?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [meId, setMeId] = useState("");
  useEffect(() => {
    fetchSignedInUser()
      .then((me) => setMeId(me.id))
      .catch(() => undefined);
  }, []);
  const [error, setError] = useState<string | null>(null);
  const [existingQuery, setExistingQuery] = useState("");
  const [confirm, setConfirm] = useState<Draft[] | null>(null);

  const existingNames = useMemo(() => new Set(policies.items.map((row) => rowTitle(row).trim().toLowerCase())), [policies.items]);
  const templateRows = useMemo(() => {
    const needle = templateQuery.trim().toLowerCase();
    return templates.items
      .filter((row) => typeof row.id === "string")
      .filter((row) => !needle || `${row.name} ${row.description}`.toLowerCase().includes(needle))
      .sort((a, b) => String(a.name).localeCompare(String(b.name)));
  }, [templates.items, templateQuery]);
  const templateSelection = useCheckedIds(templateRows.map((row) => String(row.id)));
  const existingRows = useMemo(() => {
    const needle = existingQuery.trim().toLowerCase();
    return policies.items
      .filter((row) => typeof row.id === "string")
      .filter((row) => !needle || rowTitle(row).toLowerCase().includes(needle))
      .sort((a, b) => rowTitle(a).localeCompare(rowTitle(b)));
  }, [policies.items, existingQuery]);
  const existingSelection = useCheckedIds(existingRows.map((row) => String(row.id)));
  const pickedExisting = existingRows.filter((row) => existingSelection.checkedIds.has(String(row.id)));
  /** Existing policies as edit drafts. A policy already being edited isn't added twice; `state` also updates those. */
  const editExisting = (rows: ReviewRow[], state?: string) => {
    const ids = new Set(rows.map((row) => String(row.id)));
    const open = drafts.filter((draft) => draft.targetId && draft.status !== "created");
    const openIds = new Set(open.map((draft) => draft.targetId));
    const next = rows
      .filter((row) => !openIds.has(String(row.id)))
      .map((row) => {
        const draft = editDraftOf(row);
        if (state) draft.policy.state = state;
        return draft;
      });
    if (state) {
      setDrafts((current) =>
        current.map((draft) => (draft.targetId && ids.has(draft.targetId) && draft.status !== "created" ? { ...draft, policy: { ...draft.policy, state } } : draft)),
      );
    }
    add(next);
    return [...open.filter((draft) => ids.has(String(draft.targetId))), ...next];
  };
  const draftSelection = useCheckedIds(drafts.map((draft) => draft.key));
  const selectedDrafts = drafts.filter((draft) => draftSelection.checkedIds.has(draft.key));

  const add = (next: Draft[]) => {
    setDrafts((current) => [...current, ...next]);
    setError(null);
  };
  const update = (key: string, change: Partial<Draft>) => setDrafts((current) => current.map((draft) => (draft.key === key ? { ...draft, ...change } : draft)));

  /** Opens a draft (or a blank policy) in the wizard. */
  const toWizard = (draft: Draft | null) => {
    openBuilder(draft?.key ?? null, draft?.policy ?? structuredClone(BLANK));
    navigate(WIZARD_PATH);
  };
  // `?edit={id}` (the inspector's Edit button): open that policy once the list has it.
  const opened = useRef("");
  useEffect(() => {
    if (!editId || opened.current === editId) return;
    const row = policies.items.find((item) => item.id === editId);
    if (!row) return;
    opened.current = editId;
    const [draft] = editExisting([row]);
    if (draft) openBuilder(draft.key, draft.policy);
  }, [editId, policies.items]); // eslint-disable-line react-hooks/exhaustive-deps

  const addText = (text: string, source: string) => {
    try {
      const found = parsePolicies(text);
      if (!found.length) throw new Error("No Conditional Access policies found in the JSON.");
      add(found.map((policy) => draftOf(source, policy)));
    } catch (reason) {
      setError(`${source}: ${reason instanceof Error ? reason.message : String(reason)}`);
    }
  };
  const addFiles = async (files: File[]) => {
    for (const file of files) addText(await file.text(), file.name);
  };
  const addTemplates = () => {
    const picked = templateRows.filter((row) => templateSelection.checkedIds.has(String(row.id)));
    add(picked.map((row: ReviewRow) => draftOf(`Template · ${row.name}`, templatePolicy(row, meId))));
  };

  /** Creates or updates each draft in turn; true when all of them were saved. */
  const createDrafts = async (list: Draft[]) => {
    setBusy(true);
    let ok = true;
    // One at a time keeps Graph throttling and the per-row status readable.
    for (const draft of list.filter((item) => item.status !== "created")) {
      update(draft.key, { status: "creating", message: undefined });
      try {
        if (draft.targetId) {
          await updateConditionalAccessPolicy(draft.targetId, bodyFor(draft, mode));
          update(draft.key, { status: "created", created: { ...draft.policy, id: draft.targetId }, message: undefined });
          requestObjectRefresh(draft.targetId);
        } else {
          const created = await createConditionalAccessPolicy(bodyFor(draft, mode));
          update(draft.key, { status: "created", created, message: undefined });
        }
      } catch (reason) {
        ok = false;
        update(draft.key, { status: "error", message: String(reason) });
      }
    }
    setBusy(false);
    policies.reload();
    return ok;
  };
  /** Edits overwrite live policies, so they go through a review first; new drafts save straight away. */
  const save = async (list: Draft[]) => {
    const pending = list.filter((item) => item.status !== "created");
    if (pending.some((draft) => draft.targetId)) {
      setConfirm(pending);
      return false;
    }
    return createDrafts(pending);
  };
  const createSelected = () => save(selectedDrafts);

  const builderDraft = drafts.find((draft) => draft.key === builder.key);
  /** What the wizard is editing, as a draft: its body keeps the state picked on the Review step. */
  const wizardDraft: Draft = builderDraft ? { ...builderDraft, policy: builder.policy } : { key: "wizard", source: "Builder", policy: builder.policy };
  /** Wizard save: the Review step is the confirmation, so this POSTs or PATCHes straight away and opens the policy. */
  const saveWizard = async () => {
    const draft: Draft = builderDraft ? { ...wizardDraft, status: undefined } : draftOf("Builder", builder.policy);
    if (builderDraft) update(draft.key, { policy: draft.policy, status: "creating", message: undefined });
    else add([{ ...draft, status: "creating" }]);
    setBuilder({ ...builder, key: draft.key });
    setBusy(true);
    try {
      const body = bodyFor(draft, "source");
      let created: Policy;
      if (draft.targetId) {
        await updateConditionalAccessPolicy(draft.targetId, body);
        created = { ...draft.policy, id: draft.targetId };
        requestObjectRefresh(draft.targetId);
      } else {
        created = await createConditionalAccessPolicy(body);
      }
      update(draft.key, { status: "created", created, message: undefined });
      policies.reload();
      navigate(policyLink(created as ReviewRow).href);
    } catch (reason) {
      // The wizard stays on Review with the error and the body that was sent.
      update(draft.key, { status: "error", message: String(reason) });
    } finally {
      setBusy(false);
    }
  };

  const warnings = (draft: Draft, stateMode: StateMode = mode) => {
    const body = bodyFor(draft, stateMode);
    const notes: string[] = [];
    const name = String(body.displayName ?? "").trim().toLowerCase();
    const renamed = Boolean(draft.targetId) && name !== String(draft.original?.displayName ?? "").trim().toLowerCase();
    if ((!draft.targetId || renamed) && existingNames.has(name)) notes.push("A policy with this name already exists");
    if (draft.targetId) {
      const changes = changesOf(draft);
      notes.unshift(changes.length ? `Changes: ${changes.join(", ")}` : "No changes yet");
      if (body.state === "enabled" && draft.original?.state !== "enabled") notes.push("Will be enforced (On) as soon as it's saved");
      return notes;
    }
    if (body.state === "enabled") notes.push("Will be enforced (On) as soon as it's created");
    const ids = new Set(JSON.stringify(body.conditions ?? {}).match(GUID) ?? []);
    if (ids.size) notes.push(`References ${ids.size} object id${ids.size === 1 ? "" : "s"} that must exist in this tenant`);
    return notes;
  };

  const editTarget = wizardDraft.targetId;
  const waitingForEdit = !bulk && Boolean(editId) && editTarget !== editId;
  const wizardBody = bodyFor(wizardDraft, "source");

  return (
    <div className="ca-viewer">
      <PageHeader
        eyebrow="Entra · Conditional Access"
        title={bulk ? "Import and bulk edit Conditional Access policies" : editTarget ? "Edit Conditional Access policy" : "New Conditional Access policy"}
        description={
          bulk
            ? "Edit existing policies in bulk, import JSON, or start from Microsoft's templates. Review the drafts, then save them together."
            : "Step through the policy the way the Entra portal lays it out. Nothing is written until you save on the Review step."
        }
        onRefresh={() => {
          policies.reload();
          if (bulk) templates.reload();
        }}
        refreshing={policies.loading || templates.loading}
        platformChips={false}
        actions={
          bulk ? (
            <button type="button" className="axis-btn axis-btn-primary" onClick={() => toWizard(null)}>
              New policy
            </button>
          ) : (
            <button type="button" className="axis-btn" onClick={() => navigate(`${WIZARD_PATH}?bulk=1`)}>
              Import / bulk{drafts.length ? ` (${drafts.length})` : ""}
            </button>
          )
        }
      />

      {!bulk ? (
        <Panel padded>
          {waitingForEdit ? (
            <p className="muted">{policies.loading ? "Loading the policy…" : policies.error || "That policy isn't in this tenant's list. Refresh, or open it again from Policies."}</p>
          ) : (
            <>
              {editTarget ? (
                <div className="axis-alert">Editing “{String(wizardDraft.original?.displayName ?? "")}”. Saving overwrites it in the tenant.</div>
              ) : null}
              <CaPolicyWizard
                key={`${builder.key ?? "new"}-${builder.nonce}`}
                policy={builder.policy}
                editing={Boolean(editTarget)}
                onChange={(policy) => setBuilder({ ...builder, policy })}
                review={
                  <>
                    {warnings(wizardDraft, "source").map((note) => (
                      <div key={note} className="ca-warn">
                        {note}
                      </div>
                    ))}
                    {builderDraft?.status === "error" ? <pre className="axis-alert axis-alert-danger ca-error">{builderDraft.message}</pre> : null}
                    <details open={builderDraft?.status === "error"}>
                      <summary>
                        <code>{editTarget ? `PATCH /beta/identity/conditionalAccess/policies/${editTarget}` : "POST /beta/identity/conditionalAccess/policies"}</code>
                      </summary>
                      <pre className="ca-body">{JSON.stringify(wizardBody, null, 2)}</pre>
                    </details>
                    <div className="ca-form-actions">
                      <button type="button" className="axis-btn" onClick={() => void navigator.clipboard.writeText(JSON.stringify(wizardBody, null, 2))}>
                        Copy request body
                      </button>
                    </div>
                  </>
                }
                finish={(blocked) => (
                  <>
                    <button
                      type="button"
                      className="axis-btn"
                      disabled={busy}
                      onClick={() => {
                        if (builderDraft) update(builderDraft.key, { policy: builder.policy, status: undefined, message: undefined });
                        else add([draftOf("Builder", builder.policy)]);
                        openBuilder(null, structuredClone(BLANK));
                        navigate(`${WIZARD_PATH}?bulk=1`);
                      }}
                    >
                      Add to drafts
                    </button>
                    <button
                      type="button"
                      className="axis-btn"
                      disabled={busy}
                      onClick={() => (editTarget ? navigate(policyLink({ id: editTarget } as ReviewRow).href) : openBuilder(null, structuredClone(BLANK)))}
                    >
                      {editTarget ? "Cancel" : "Start over"}
                    </button>
                    <button type="button" className="axis-btn axis-btn-primary" disabled={blocked || busy} onClick={() => void saveWizard()}>
                      {busy ? "Saving…" : editTarget ? "Save changes" : `Create as ${STATE_TEXT[String(builder.policy.state)] ?? "set"}`}
                    </button>
                  </>
                )}
              />
            </>
          )}
        </Panel>
      ) : null}

      {bulk ? (
        <>
          <Panel padded>
            <PanelHead title="Add drafts" hint="Nothing is written to the tenant until you save the drafts below." />
            <div className="tab-row">
              {(
                [
                  ["existing", "Edit existing"],
                  ["import", "Import JSON"],
                  ["template", "From template"],
                ] as const
              ).map(([key, label]) => (
                <button key={key} type="button" className={`tab-btn${tab === key ? " active" : ""}`} onClick={() => setTab(key)}>
                  {label}
                </button>
              ))}
            </div>

            {tab === "existing" ? (
              <>
                <div className="ca-form-actions">
                  <input className="axis-input" value={existingQuery} placeholder="Filter policies" onChange={(event) => setExistingQuery(event.target.value)} />
                  <button type="button" className="axis-btn" disabled={!pickedExisting.length} onClick={() => editExisting(pickedExisting)}>
                    Edit selected ({pickedExisting.length})
                  </button>
                  <select
                    className="axis-input"
                    style={{ flex: "0 0 auto", minWidth: 0 }}
                    value=""
                    disabled={!pickedExisting.length}
                    onChange={(event) => {
                      if (event.target.value) editExisting(pickedExisting, event.target.value);
                    }}
                  >
                    <option value="">Set state of selected…</option>
                    <option value="enabled">On</option>
                    <option value="enabledForReportingButNotEnforced">Report-only</option>
                    <option value="disabled">Off</option>
                  </select>
                </div>
                <div className="axis-table-wrap ca-signins">
                  <table className="axis-table">
                    <thead>
                      <tr>
                        <th className="axis-table-check">
                          <SelectCheckbox
                            checked={existingSelection.allSelected}
                            indeterminate={existingSelection.checkedIds.size > 0 && !existingSelection.allSelected}
                            disabled={!existingRows.length}
                            label="Select all policies"
                            onChange={existingSelection.toggleAll}
                          />
                        </th>
                        <th>Policy</th>
                        <th>State</th>
                        <th>Modified</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {existingRows.map((row) => {
                        const id = String(row.id);
                        return (
                          <tr key={id} className="row-link" onClick={() => existingSelection.toggle(id)}>
                            <td className="axis-table-check" onClick={(event) => event.stopPropagation()}>
                              <SelectCheckbox checked={existingSelection.checkedIds.has(id)} label={`Select ${rowTitle(row)}`} onChange={() => existingSelection.toggle(id)} />
                            </td>
                            <td>{rowTitle(row)}</td>
                            <td className="muted">{STATE_TEXT[String(row.state)] ?? String(row.state ?? "")}</td>
                            <td className="muted">{String(row.modifiedDateTime ?? row.createdDateTime ?? "").slice(0, 10)}</td>
                            <td onClick={(event) => event.stopPropagation()}>
                              <button type="button" className="axis-btn" onClick={() => toWizard(editExisting([row])[0] ?? null)}>
                                Edit in wizard
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                      {!existingRows.length ? (
                        <tr>
                          <td colSpan={5} className="muted">
                            {policies.loading ? "Loading policies…" : "No policies."}
                          </td>
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                </div>
              </>
            ) : tab === "import" ? (
              <div className="ca-import">
                <p className="muted">
                  Accepts one policy, an array of policies, or a Graph list response: Axis exports, Entra portal downloads, or <code>GET /identity/conditionalAccess/policies</code>.
                </p>
                <textarea className="axis-input ca-json" rows={6} value={paste} placeholder="Paste JSON here, or choose files" onChange={(event) => setPaste(event.target.value)} />
                <div className="ca-form-actions">
                  <FilePickButton label="Choose files…" accept=".json,application/json" onFiles={addFiles} />
                  <button
                    type="button"
                    className="axis-btn"
                    disabled={!paste.trim()}
                    onClick={() => {
                      addText(paste, "Pasted JSON");
                      setPaste("");
                    }}
                  >
                    Add pasted JSON
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="ca-form-actions">
                  <input className="axis-input" value={templateQuery} placeholder="Filter templates" onChange={(event) => setTemplateQuery(event.target.value)} />
                  <button type="button" className="axis-btn" disabled={templateSelection.checkedIds.size === 0} onClick={addTemplates}>
                    Add selected ({templateSelection.checkedIds.size})
                  </button>
                </div>
                <div className="axis-table-wrap ca-signins">
                  <table className="axis-table">
                    <thead>
                      <tr>
                        <th className="axis-table-check">
                          <SelectCheckbox
                            checked={templateSelection.allSelected}
                            indeterminate={templateSelection.checkedIds.size > 0 && !templateSelection.allSelected}
                            disabled={templateRows.length === 0}
                            label="Select all templates"
                            onChange={templateSelection.toggleAll}
                          />
                        </th>
                        <th>Template</th>
                        <th>Description</th>
                        <th>In tenant</th>
                      </tr>
                    </thead>
                    <tbody>
                      {templateRows.map((row) => {
                        const id = String(row.id);
                        const matched = Array.isArray(row.matchedPolicies) && row.matchedPolicies.length > 0;
                        return (
                          <tr key={id} className="row-link" onClick={() => templateSelection.toggle(id)}>
                            <td className="axis-table-check" onClick={(event) => event.stopPropagation()}>
                              <SelectCheckbox checked={templateSelection.checkedIds.has(id)} label={`Select ${row.name}`} onChange={() => templateSelection.toggle(id)} />
                            </td>
                            <td>{String(row.name ?? id)}</td>
                            <td className="muted">{String(row.description ?? "")}</td>
                            <td className="muted">{matched ? "Has policy" : "—"}</td>
                          </tr>
                        );
                      })}
                      {templateRows.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="muted">
                            {templates.loading ? "Loading templates…" : "No templates."}
                          </td>
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                </div>
                {templates.error ? <div className="axis-alert axis-alert-danger">{templates.error}</div> : null}
              </>
            )}
            {error ? <div className="axis-alert axis-alert-danger">{error}</div> : null}
          </Panel>

          <Panel padded>
            <PanelHead title={`Drafts (${drafts.length})`} hint="New drafts are created with the state you pick here; edits keep the state set on their row. Report-only logs what a policy would do without enforcing it." />
            <div className="ca-form-actions">
              <label className="ca-toggle">
                Create as
                <select className="axis-input" value={mode} onChange={(event) => setMode(event.target.value as StateMode)}>
                  <option value="enabledForReportingButNotEnforced">Report-only (recommended)</option>
                  <option value="disabled">Off</option>
                  <option value="source">Keep the state in each draft</option>
                </select>
              </label>
              <span className="ca-spacer" />
              <button
                type="button"
                className="axis-btn"
                disabled={selectedDrafts.length === 0}
                onClick={() =>
                  void saveTextFile({
                    contents: JSON.stringify(
                      selectedDrafts.map((draft) => bodyFor(draft, mode)),
                      null,
                      2,
                    ),
                    suggestedName: "conditional-access-drafts.json",
                    title: "Export drafts",
                  })
                }
              >
                Export JSON ({selectedDrafts.length})
              </button>
              <button
                type="button"
                className="axis-btn"
                disabled={selectedDrafts.length === 0 || busy}
                onClick={() => setDrafts((current) => current.filter((draft) => !draftSelection.checkedIds.has(draft.key)))}
              >
                Remove ({selectedDrafts.length})
              </button>
              <button type="button" className="axis-btn axis-btn-primary" disabled={selectedDrafts.length === 0 || busy} onClick={() => void createSelected()}>
                {busy ? "Saving…" : `Save selected (${selectedDrafts.length})`}
              </button>
            </div>

            <div className="axis-table-wrap">
              <table className="axis-table">
                <thead>
                  <tr>
                    <th className="axis-table-check">
                      <SelectCheckbox
                        checked={draftSelection.allSelected}
                        indeterminate={draftSelection.checkedIds.size > 0 && !draftSelection.allSelected}
                        disabled={drafts.length === 0}
                        label="Select all drafts"
                        onChange={draftSelection.toggleAll}
                      />
                    </th>
                    <th>Name</th>
                    <th>Source</th>
                    <th>State</th>
                    <th>Checks</th>
                    <th>Result</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {drafts.map((draft) => {
                    const body = bodyFor(draft, mode);
                    const open = editing?.key === draft.key;
                    return [
                      <tr key={draft.key}>
                        <td className="axis-table-check">
                          <SelectCheckbox checked={draftSelection.checkedIds.has(draft.key)} label={`Select ${body.displayName}`} onChange={() => draftSelection.toggle(draft.key)} />
                        </td>
                        <td>
                          <input
                            className="axis-input"
                            value={String(draft.policy.displayName ?? "")}
                            disabled={draft.status === "created"}
                            onChange={(event) => update(draft.key, { policy: { ...draft.policy, displayName: event.target.value } })}
                          />
                        </td>
                        <td className="muted">{draft.source}</td>
                        <td>
                          {draft.targetId ? (
                            <select
                              className="axis-input"
                              value={String(draft.policy.state ?? "")}
                              disabled={draft.status === "created"}
                              onChange={(event) => update(draft.key, { policy: { ...draft.policy, state: event.target.value } })}
                            >
                              <option value="enabled">On</option>
                              <option value="enabledForReportingButNotEnforced">Report-only</option>
                              <option value="disabled">Off</option>
                            </select>
                          ) : (
                            STATE_TEXT[String(body.state)] ?? String(body.state ?? "—")
                          )}
                        </td>
                        <td className="ca-reason">
                          {warnings(draft).map((note) => (
                            <div key={note} className="ca-warn">
                              {note}
                            </div>
                          ))}
                        </td>
                        <td>
                          {draft.status === "created" && draft.created ? (
                            <button type="button" className="axis-link" onClick={() => navigate(policyLink(draft.created as ReviewRow).href)}>
                              {draft.targetId ? "Updated" : "Created"} · open
                            </button>
                          ) : draft.status === "creating" ? (
                            <span className="muted">Saving…</span>
                          ) : draft.status === "error" ? (
                            <span className="ca-error">{draft.message}</span>
                          ) : null}
                        </td>
                        <td className="ca-row-actions">
                          <button type="button" className="axis-btn" disabled={draft.status === "created"} onClick={() => toWizard(draft)}>
                            Edit
                          </button>
                          <button
                            type="button"
                            className="axis-btn"
                            disabled={draft.status === "created"}
                            onClick={() => setEditing(open ? null : { key: draft.key, text: JSON.stringify(draft.policy, null, 2) })}
                          >
                            {open ? "Close JSON" : "Edit JSON"}
                          </button>
                        </td>
                      </tr>,
                      open ? (
                        <tr key={`${draft.key}-json`}>
                          <td colSpan={7}>
                            <textarea
                              className="axis-input ca-json"
                              rows={18}
                              value={editing?.text ?? ""}
                              onChange={(event) => {
                                const text = event.target.value;
                                try {
                                  update(draft.key, { policy: asRecord(JSON.parse(text)) });
                                  setEditing({ key: draft.key, text });
                                } catch (reason) {
                                  setEditing({ key: draft.key, text, error: String(reason) });
                                }
                              }}
                            />
                            {editing?.error ? <div className="ca-error">{editing.error}</div> : null}
                          </td>
                        </tr>
                      ) : null,
                    ];
                  })}
                  {drafts.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="muted">
                        No drafts yet. Edit existing policies, import JSON, or pick templates above.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
            {policies.error ? <div className="axis-alert axis-alert-danger">{policies.error}</div> : null}
          </Panel>
        </>
      ) : null}

      {confirm ? (
        <div className="axis-modal-backdrop">
          <div className="axis-modal" role="dialog" aria-modal="true" aria-labelledby="ca-confirm-title">
            <h2 id="ca-confirm-title">
              Save {confirm.length} polic{confirm.length === 1 ? "y" : "ies"}?
            </h2>
            <p className="muted">Edits overwrite the existing policies in the tenant. Each write is logged under Write activity.</p>
            <ul className="ca-confirm-list">
              {confirm.map((draft) => {
                const body = bodyFor(draft, mode);
                const changes = changesOf(draft);
                return (
                  <li key={draft.key}>
                    <strong>{String(body.displayName ?? "")}</strong>{" "}
                    <span className="muted">
                      {draft.targetId ? (changes.length ? `update: ${changes.join(", ")}` : "update: no changes") : `new, ${STATE_TEXT[String(body.state)] ?? ""}`}
                    </span>
                    {body.state === "enabled" && draft.original?.state !== "enabled" ? <span className="ca-warn"> · will be enforced</span> : null}
                  </li>
                );
              })}
            </ul>
            <div className="axis-modal-actions">
              <button type="button" className="axis-btn" disabled={busy} onClick={() => setConfirm(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="axis-btn axis-btn-primary"
                disabled={busy}
                onClick={() => {
                  const list = confirm;
                  setConfirm(null);
                  void createDrafts(list);
                }}
              >
                Save
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
