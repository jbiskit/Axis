import { useEffect, useRef, useState } from "react";
import { useNativeDialogDismiss } from "./ui/useDialogDismiss";
import { loadStoredSources, packTitle } from "../lib/baselines/sources";
import { listPackItems, pickLocalPackFolder } from "../lib/tauri";
import type { PortfolioPack } from "../lib/portfolioPacks";
import type { RestoreCandidate } from "../types/clientContainer";
import { canCompareSource, localPackRoot } from "./packs/packCompare";
import { PackContents } from "./PackContents";

export function PortfolioPackEditor({ original, onSave, onClose }: {
  original?: PortfolioPack;
  onSave: (pack: PortfolioPack) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [sources] = useState(() => loadStoredSources().filter(canCompareSource));
  const [name, setName] = useState(original?.name ?? "");
  const [root, setRoot] = useState(original?.root ?? "");
  const [rows, setRows] = useState<RestoreCandidate[]>([]);
  const [keys, setKeys] = useState(new Set(original?.keys));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);

  useEffect(() => {
    if (!root) return;
    let cancelled = false;
    setLoading(true);
    setError("");
    setRows([]);
    void listPackItems(root).then(items => {
      if (cancelled) return;
      if (!items.length) throw new Error("No policies found. Choose a local Axis policy pack or a flat pack folder.");
      if (new Set(items.map(i => i.key)).size !== items.length) throw new Error("This folder contains duplicate policy identities. Resolve the duplicates before saving.");
      setRows(items);
      if (original) {
        setKeys(new Set(original.keys));
      } else {
        setKeys(new Set(items.map(i => i.key)));
      }
    }).catch(e => { if (!cancelled) setError(String(e)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [root, original, revision]);

  function useFolder(path: string, label?: string) {
    if (!path) return;
    setRoot(path);
    if (!name.trim()) setName(label || path.split(/[\\/]/).filter(Boolean).pop() || "");
    setRevision(n => n + 1);
  }
  async function browse() {
    try {
      const path = await pickLocalPackFolder("Choose a local policy pack");
      if (path) useFolder(path);
    } catch (e) { setError(String(e)); }
  }
  const available = new Set(rows.map(i => i.key));
  const missing = [...keys].filter(key => !available.has(key));
  const dirty = name !== (original?.name ?? "") || root !== (original?.root ?? "") ||
    keys.size !== (original?.keys.length ?? 0) || !!original?.keys.some(key => !keys.has(key));
  const { requestDismiss, confirmation, dialogProps } = useNativeDialogDismiss(dialog, onClose, dirty);
  return <dialog ref={dialog} className="axis-modal tenant-connections portfolio-pack-editor"
    aria-labelledby="pack-editor-title" {...dialogProps}>
    {confirmation}
    <header>
      <h2 id="pack-editor-title">{original ? "Edit policy pack" : "Define a policy pack"}</h2>
      <p className="muted">Choose a source and the policies to check. Axis saves the selection locally and reads the files again on each evaluation.</p>
    </header>
    <div className="connection-body">
      <div className="tenant-tools">
        {!!sources.length && <select className="axis-input" aria-label="Local pack source" value=""
          onChange={e => {
            const source = sources[Number(e.target.value)];
            if (source) useFolder(localPackRoot(source), packTitle(source));
          }}>
          <option value="" disabled>Choose from Library…</option>
          {sources.map((s, i) => <option key={i} value={i}>{packTitle(s)} · {localPackRoot(s)}</option>)}
        </select>}
        <button className="axis-btn" onClick={() => void browse()}>Browse folders…</button>
        {root && <span>{root}</span>}
      </div>
      <label>Pack name
        <input className="axis-input" value={name} placeholder="Example · Windows workstation baseline" maxLength={100}
          onChange={e => setName(e.target.value)} />
      </label>
      {loading && <div role="status">Reading pack…</div>}
      {error && <div role="alert" className="tenant-issue">{error}</div>}
      {!!rows.length && <>
        {!!missing.length && <div className="axis-alert axis-alert-warning">
          <details><summary>{missing.length} saved policies are missing from the source</summary>{missing.map(key => <div key={key}>{key}</div>)}</details>
          <button className="axis-btn" onClick={() => setKeys(new Set([...keys].filter(key => available.has(key))))}>Remove missing entries from this definition</button>
        </div>}
        <PackContents key={root} root={root} rows={rows} keys={keys} setKeys={setKeys} />
      </>}
    </div>
    <footer>
      <button className="axis-btn" onClick={requestDismiss}>Cancel</button>
      <button className="axis-btn axis-btn-primary" disabled={!name.trim() || loading || !rows.length || !keys.size || !!missing.length}
        onClick={() => {
          try { onSave({ id: original?.id ?? crypto.randomUUID(), name: name.trim(), root, keys: [...keys] }); }
          catch (e) { setError(String(e)); }
        }}>Save pack</button>
    </footer>
  </dialog>;
}
