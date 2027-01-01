import { useEffect, useMemo, useState } from "react";
import { domainType, profileKey, profilePlatform, profileSchema, profileType, ringType, type Field } from "../../lib/deviceConfiguration";
import { humanizeSettingToken } from "../../lib/catalogSettingDisplay";
import { useInspectorDirty } from "../../lib/inspectorDrafts";
import { useReadOnly } from "../../lib/readOnly";
import { fetchCompliancePropertyDocs, importPackJsonDocument, pickJsonFiles, saveDeviceConfiguration } from "../../lib/tauri";
import type { CompliancePropertyDoc } from "../../types/inventory";
import { Modal } from "../modules/DefenderCreateDialog";
import { BooleanToggle } from "./BooleanToggle";
import { useInspectorSaveAction } from "./inspectorSave";
import { SelectCheckbox } from "./PolicyBulkAssign";
import { SettingValueDiff } from "./SettingValueDiff";

type Profile = Record<string, unknown>;
type Created = (id: string, name: string, type: string) => void;
const populated = (v: unknown) => v != null && v !== "" && (!Array.isArray(v) || v.length > 0);
const format = (v: unknown) => v == null ? "Not configured" : typeof v === "object" ? JSON.stringify(v, null, 2) : String(v);
const domainInputs = new Set(["activeDirectoryDomainName", "computerNameStaticPrefix", "organizationalUnit"]);
const collection = (field: Field) => field.type.startsWith("Collection(");
const complex = (field: Field) => collection(field) || (!field.type.startsWith("Edm.") && !field.options.length);
const numeric = (field: Field) => /^Edm\.(Int\d+|Byte|SByte|Double|Decimal|Single)$/.test(field.type);
const friendly = (text?: string | null) => text && !/^l_/i.test(text) ? text : undefined;

function useSchema() {
  const [profiles, setProfiles] = useState<Map<string, Field[]> | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    profileSchema().then((data) => { if (active) setProfiles(data); })
      .catch((err) => { if (active) setError(String(err)); });
    return () => { active = false; };
  }, []);
  return { profiles, error };
}

function parse(field: Field, raw: string | null) {
  if (raw == null) return null;
  if (field.type === "Edm.Boolean") return raw === "true";
  if (numeric(field)) {
    const n = Number(raw);
    if (!raw.trim() || !Number.isFinite(n) || (/Int|Byte/.test(field.type) && !Number.isSafeInteger(n))) throw new Error("Enter a valid number.");
    return n;
  }
  if (complex(field)) {
    const value = JSON.parse(raw);
    if (collection(field) ? !Array.isArray(value) : !value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error(collection(field) ? "Enter a JSON array." : "Enter a JSON object.");
    }
    return value;
  }
  return raw;
}

export function DeviceConfigurationEditor({ object, onSaved, creating = false, onBusy }: {
  object: Profile; onSaved: Created; creating?: boolean; onBusy?: (busy: boolean) => void;
}) {
  const readOnly = useReadOnly();
  const type = String(object["@odata.type"] ?? "");
  const id = creating ? undefined : String(object.id ?? "");
  const { profiles, error: schemaError } = useSchema();
  const schema = profiles?.get(type);
  const [docs, setDocs] = useState<CompliancePropertyDoc[]>([]);
  const [draft, setDraft] = useState<Record<string, string | null>>({});
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(creating && (!object.displayName || type === domainType));
  const [checked, setChecked] = useState<string[]>([]);
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    fetchCompliancePropertyDocs(type).then(({ properties }) => { if (active) setDocs(properties); }).catch(() => {});
    return () => { active = false; };
  }, [type]);
  const fields = useMemo(() => {
    const available = new Map<string, Field>((schema ?? []).map((f) => [f.key, f]));
    for (const key of Object.keys(object).filter(profileKey)) {
      if (!available.has(key)) available.set(key, { key, type: "", options: [], nullable: false });
    }
    return [...available.values()].filter((field) => type !== ringType ||
      !/^(feature|quality)Updates(Paused|PauseStartDate|PauseExpiryDateTime|WillBeRolledBack|RollbackStartDateTime)$/.test(field.key)
    ).map((f) => {
      const doc = docs.find((d) => d.name === f.key);
      return { ...f, label: friendly(f.label) ?? friendly(doc?.label) ?? humanizeSettingToken(f.key),
        description: friendly(f.description) ?? friendly(doc?.description) };
    });
  }, [schema, object, docs, type]);
  const body: Profile = { "@odata.type": type };
  const problems: string[] = [];
  for (const field of fields) {
    const key = field.key;
    try {
      const value = key in draft ? parse(field, draft[key]) : object[key];
      if (!field.type) {
        if (creating && populated(value)) throw new Error("Unknown property in the imported profile.");
        continue;
      }
      if (creating ? value != null : key in draft && JSON.stringify(value) !== JSON.stringify(object[key])) body[key] = value;
    } catch (err) {
      problems.push(`${field.label}: ${String(err)}`);
    }
  }
  if (type === domainType && (creating || "computerNameStaticPrefix" in body)) {
    const prefix = String(body.computerNameStaticPrefix ?? "");
    if (!prefix || prefix.length > 15) problems.push("Enter a computer name prefix of 1–15 characters.");
    else if (!("computerNameSuffixRandomCharCount" in body) ||
      ("computerNameStaticPrefix" in draft && !("computerNameSuffixRandomCharCount" in draft))) {
      body.computerNameSuffixRandomCharCount = 15 - prefix.length;
    }
    if (creating && !body.activeDirectoryDomainName) problems.push("Enter the Active Directory domain name.");
  }
  if (type === domainType && "computerNameSuffixRandomCharCount" in body) {
    const suffix = Number(body.computerNameSuffixRandomCharCount);
    if (suffix < 0 || suffix + String(body.computerNameStaticPrefix ?? object.computerNameStaticPrefix ?? "").length > 15) {
      problems.push("The computer name prefix and random suffix together must fit within 15 characters.");
    }
  }
  const changes = fields.filter((f) => f.key in body);
  const name = String(body.displayName ?? object.displayName ?? "").trim();
  const disabled = readOnly || busy || !schema || !name || !changes.length || problems.length > 0;
  const settings = fields.filter((f) => !["displayName", "description"].includes(f.key));
  if (type === domainType) settings.sort((a, b) => Number(a.key.startsWith("deviceManagement")) - Number(b.key.startsWith("deviceManagement")));
  const visible = settings.filter((f) => (all || populated(object[f.key]) || f.key in draft)
    && [f.key, f.label, format(object[f.key])].join(" ").toLowerCase().includes(query.toLowerCase().trim()));
  const clearable = visible.filter((f) => f.type && (f.nullable || collection(f)) && populated(object[f.key]));
  const selected = clearable.filter((f) => checked.includes(f.key));
  const set = (key: string, raw: string | null) => setDraft((old) => ({ ...old, [key]: raw }));
  const revert = (key: string) => setDraft((old) => { const next = { ...old }; delete next[key]; return next; });
  useInspectorDirty("device-configuration:" + id, !creating && (changes.length > 0 || problems.length > 0));
  useInspectorSaveAction(creating ? null : { label: "Review changes", onSave: () => setReview(true), disabled, busy });

  async function save() {
    if (disabled || !review) return;
    setBusy(true);
    onBusy?.(true);
    setError("");
    try {
      let saved: string;
      if (type === ringType) {
        const result = await importPackJsonDocument({ document: body, displayName: name });
        if (!result.result || result.error) throw new Error(result.error || "Ring import failed.");
        saved = result.result.id;
      } else {
        saved = await saveDeviceConfiguration(body, id, typeof object.lastModifiedDateTime === "string" ? object.lastModifiedDateTime : undefined);
      }
      setDraft({});
      setReview(false);
      setChecked([]);
      onSaved(saved, name, type);
    } catch (err) {
      setError(String(err));
    } finally {
      onBusy?.(false);
      setBusy(false);
    }
  }

  const domainInput = (key: string) => creating && type === domainType && domainInputs.has(key);

  function control(field: Field) {
    const { key, label } = field;
    const raw = draft[key];
    const value = object[key];
    if (domainInput(key)) {
      return <input className="axis-input" aria-label={label} value={raw === undefined ? String(value ?? "") : raw ?? ""}
        onChange={(e) => set(key, e.target.value || null)} />;
    }
    if (raw === undefined) {
      const display = key === "computerNameSuffixRandomCharCount" && key in body ? body[key] : value;
      return <div className="classic-value">{field.options.length && typeof display === "string" ? humanizeSettingToken(display) : format(display)}</div>;
    }
    if (raw === null) return <span className="muted">Clear on save</span>;
    if (field.type === "Edm.Boolean") return <BooleanToggle checked={raw === "true"} ariaLabel={label || key} onChange={(v) => set(key, String(v))} />;
    if (field.options.length) return <select className="axis-input" aria-label={label} value={raw} onChange={(e) => set(key, e.target.value)}>
      {field.options.map((option) => <option key={option} value={option}>{humanizeSettingToken(option)}</option>)}
    </select>;
    if (complex(field) || field.type === "Edm.Binary") return <textarea className="axis-input" rows={6} aria-label={label} value={raw} onChange={(e) => set(key, e.target.value)} />;
    return <input className="axis-input" type={numeric(field) ? "number" : "text"} aria-label={label} value={raw} onChange={(e) => set(key, e.target.value)} />;
  }

  return <section className="axis-panel stack classic-profile">
    <div className="device-toolbar">
      <strong>{profileType(type)}</strong>
      {!readOnly && !review && <button type="button" className="axis-btn axis-btn-primary" disabled={disabled}
        onClick={() => { setError(""); setReview(true); }}>{creating ? "Review profile" : `Review changes (${changes.length})`}</button>}
    </div>
    {error && <div role="alert" className="axis-alert axis-alert-danger">{error}</div>}
    {!schema && <p className="muted">{schemaError || (profiles ? "Graph has no editable schema for this profile." : "Loading profile fields…")}</p>}
    {review ? <>
      <p>{creating ? "Create an unassigned profile with the tenant’s default scope tags." : "Only the changes below will be sent. Existing assignments stay in place."}</p>
      <div className="classic-rows"><SettingValueDiff added={creating} lines={changes.map((f) => ({
        label: f.label, before: creating ? "New" : format(object[f.key]), after: format(body[f.key]),
      }))} /></div>
      <div className="device-actions">
        <button type="button" className="axis-btn" disabled={busy} onClick={() => setReview(false)}>Back</button>
        <button type="button" className="axis-btn axis-btn-primary" disabled={disabled} onClick={() => void save()}>
          {busy ? "Saving…" : creating ? "Create profile" : "Save changes"}
        </button>
      </div>
    </> : <>
      {creating && <>
        <label className="device-field">Profile name<input className="axis-input" value={draft.displayName ?? String(object.displayName ?? "")} onChange={(e) => set("displayName", e.target.value)} /></label>
        <label className="device-field">Description<textarea className="axis-input" rows={2} value={draft.description ?? String(object.description ?? "")} onChange={(e) => set("description", e.target.value)} /></label>
      </>}
      <div className="device-toolbar">
        <input className="axis-input" type="search" placeholder="Search settings and values" aria-label="Search settings and values" value={query} onChange={(e) => setQuery(e.target.value)} />
        <div className="axis-seg">
          <button type="button" className={`axis-seg-btn${all ? "" : " is-active"}`} aria-pressed={!all} onClick={() => setAll(false)}>With values</button>
          <button type="button" className={`axis-seg-btn${all ? " is-active" : ""}`} aria-pressed={all} onClick={() => setAll(true)}>All fields</button>
        </div>
      </div>
      {problems.length > 0 && <div className="axis-alert axis-alert-danger">{problems.join(" ")}</div>}
      <div className="device-toolbar">
        <span className="muted">{visible.length} of {settings.length} fields · Values include defaults returned by Graph.</span>
        {!readOnly && clearable.length > 0 && <div className="device-actions">
          <SelectCheckbox label="Select all visible clearable fields" checked={selected.length === clearable.length} indeterminate={selected.length > 0}
            onChange={() => setChecked(selected.length === clearable.length ? [] : clearable.map((f) => f.key))} />
          <button type="button" className="axis-btn" disabled={!selected.length} onClick={() => {
            for (const f of selected) set(f.key, collection(f) ? "[]" : null);
            setChecked([]);
          }}>Clear selected ({selected.length})</button>
        </div>}
        {Object.keys(draft).length > 0 && <button type="button" className="axis-btn" onClick={() => setDraft({})}>Discard changes</button>}
      </div>
      <div className="classic-rows">
        {!visible.length && <p className="muted">No matching settings. Try All fields or change the search.</p>}
        {visible.map((f) => {
          const key = f.key;
          const editing = key in draft;
          return <div key={key} className="classic-row">
            <div className="classic-label">
              {!readOnly && clearable.includes(f) && <SelectCheckbox label={`Select ${f.label}`} checked={checked.includes(key)}
                onChange={() => setChecked(checked.includes(key) ? checked.filter((k) => k !== key) : [...checked, key])} />}
              <div title={key}><strong>{f.label}</strong>{editing && <div className="muted">{key}</div>}
                {f.description && <div className="muted">{f.description}</div>}
                {editing && complex(f) && <small>JSON · {f.type}</small>}
              </div>
            </div>
            <div>{control(f)}</div>
            {!readOnly && f.type && (!domainInput(key) || editing) && <button type="button" className="axis-btn" onClick={() => editing ? revert(key) :
              set(key, object[key] != null ? format(object[key]) : f.options[0] ?? (f.type === "Edm.Boolean" ? "true" : collection(f) ? "[]" : complex(f) ? "{}" : ""))}>
              {editing ? "Revert" : populated(object[key]) ? "Edit" : "Set"}
            </button>}
          </div>;
        })}
      </div>
    </>}
  </section>;
}

export function DeviceConfigurationDialog({ mode, platform, onClose, onRing, onCreated }: {
  mode: "create" | "import"; platform?: string; onClose: () => void; onRing: () => void; onCreated: Created;
}) {
  const { profiles, error: schemaError } = useSchema();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState("");
  const [json, setJson] = useState("");
  const [busy, setBusy] = useState(false);
  const types = [...(profiles?.keys() ?? [])].filter((key) => !platform || profilePlatform(key)?.toLowerCase() === platform);
  const platforms = [...new Set(types.map((key) => profilePlatform(key) ?? "Other"))].sort();
  function load(value: unknown) {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Choose one profile exported from the inspector.");
    const doc = value as Profile;
    const object = (doc.axisExport ? doc.object : value) as Profile;
    const type = String(object?.["@odata.type"] ?? "");
    if (!profiles?.has(type)) throw new Error("This JSON has no supported device configuration type.");
    if (platform && profilePlatform(type)?.toLowerCase() !== platform) throw new Error("Choose the corresponding platform or All platforms to import this profile.");
    if (JSON.stringify(object).includes("[redacted]") || object._axisTruncated) throw new Error("Import requires a complete export without redacted fields.");
    setError("");
    setProfile(object);
  }
  async function choose() {
    try {
      const files = await pickJsonFiles("Import device configuration");
      if (!files?.length) return;
      if (files.length !== 1 || files[0].error) throw new Error(files[0].error || "Choose one JSON file.");
      load(files[0].document);
    } catch (err) { setError(String(err)); }
  }
  return <Modal kicker="Device Configuration" title={mode === "create" ? "Create profile" : "Import profile"}
    draft={[profile, json]}
    busy={busy} error={error || schemaError || null} onClose={onClose}
    footer={profile && <button type="button" className="axis-btn" disabled={busy} onClick={() => setProfile(null)}>Start over</button>}>
    <div className="classic-dialog stack">
      {!profiles && !schemaError && <p className="muted">Loading profile types…</p>}
      {profile ? <DeviceConfigurationEditor creating object={profile} onBusy={setBusy} onSaved={onCreated} /> :
        mode === "create" ? <label className="device-field">Profile type
          <select className="axis-input" disabled={!profiles} value="" onChange={(e) => {
            const type = e.target.value;
            if (type === ringType) onRing();
            else if (type) setProfile({ "@odata.type": type });
          }}>
            <option value="">Choose a profile type</option>
            {platforms.map((label) => <optgroup key={label} label={label}>
              {types.filter((key) => (profilePlatform(key) ?? "Other") === label)
                .sort((a, b) => profileType(a).localeCompare(profileType(b)))
                .map((type) => <option value={type} key={type}>{profileType(type)}</option>)}
            </optgroup>)}
          </select>
        </label> : <>
          <p>Choose an exported Graph profile or paste its JSON. Review settings before creating an unassigned copy.</p>
          <button type="button" className="axis-btn" disabled={!profiles} onClick={() => void choose()}>Choose JSON file</button>
          <textarea className="axis-input" rows={8} aria-label="Profile JSON" placeholder="Paste JSON" value={json} onChange={(e) => setJson(e.target.value)} />
          <button type="button" className="axis-btn" disabled={!profiles || !json.trim()} onClick={() => {
            try { load(JSON.parse(json)); } catch (err) { setError(String(err)); }
          }}>Load pasted profile</button>
        </>}
    </div>
  </Modal>;
}
