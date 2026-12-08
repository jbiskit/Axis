import { useEffect, useRef, useState } from "react";
import type { PickOption } from "./Picker";
import "../../styles/ca-viewer.css";

/** Dropdown with a search box and a checkbox per option; ticked items stay at the top, with a compact removable list below. */
export function MultiPicker({
  label,
  value,
  names,
  local,
  search,
  onChange,
  onName,
}: {
  label: string;
  value: string[];
  names: Record<string, string>;
  local?: PickOption[];
  search: (query: string) => Promise<PickOption[]>;
  onChange: (next: string[]) => void;
  onName: (option: PickOption) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [remote, setRemote] = useState<PickOption[]>([]);
  const [loading, setLoading] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => !box.current?.contains(event.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  useEffect(() => {
    if (!open || (local && query.trim().length < 2)) return setRemote([]);
    let cancelled = false;
    setLoading(true);
    // An empty query lists the first page of the tenant's objects, so the list isn't empty on open.
    const timer = setTimeout(() => {
      search(query.trim())
        .then((found) => !cancelled && setRemote(found))
        .catch(() => !cancelled && setRemote([]))
        .finally(() => !cancelled && setLoading(false));
    }, query ? 300 : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query]); // eslint-disable-line react-hooks/exhaustive-deps
  const needle = query.trim().toLowerCase();
  const matches = [...(local ?? []).filter((option) => !needle || `${option.label} ${option.detail ?? ""}`.toLowerCase().includes(needle)), ...remote];
  const seen = new Set<string>();
  const options: PickOption[] = [...value.map((id): PickOption => ({ id, label: names[id] ?? id })), ...matches]
    .filter((option) => !seen.has(option.id) && Boolean(seen.add(option.id)))
    .slice(0, 200);
  const toggle = (option: PickOption) => {
    if (value.includes(option.id)) return onChange(value.filter((item) => item !== option.id));
    onName(option);
    onChange([...value, option.id]);
  };
  return (
    <div className="ca-targets" ref={box}>
      <span className="ca-targets-label">{label}</span>
      <button type="button" className="axis-input ca-multi-trigger" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>{value.length ? `${value.length} selected` : "None selected"}</span>
        <span aria-hidden>▾</span>
      </button>
      {open ? (
        <div className="ca-multi-menu">
          <input className="axis-input" autoFocus value={query} placeholder="Search" onChange={(event) => setQuery(event.target.value)} />
          <ul role="listbox" aria-multiselectable>
            {options.map((option) => (
              <li key={option.id}>
                <label className="ca-multi-option">
                  <input type="checkbox" checked={value.includes(option.id)} onChange={() => toggle(option)} />
                  <span>{option.label}</span>
                  {option.detail ? <span className="muted">{option.detail}</span> : null}
                </label>
              </li>
            ))}
            {!options.length ? <li className="muted ca-multi-empty">{loading ? "Searching…" : "No matches"}</li> : null}
          </ul>
        </div>
      ) : null}
      {value.length ? (
        <ul className="ca-picked">
          {value.map((id) => (
            <li key={id} title={names[id] ?? id}>
              <span>{names[id] ?? id}</span>
              <button type="button" aria-label={`Remove ${names[id] ?? id}`} onClick={() => onChange(value.filter((item) => item !== id))}>
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
