import { useEffect, useState } from "react";
import { Dropdown } from "./Dropdown";
import "../../styles/ca-viewer.css";

export type PickOption = { id: string; label: string; detail?: string };
export const isDirectoryId = (text: string) => /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(text);
export const isAddress = (text: string) => /^[^\s@;,]+@[^\s@;,]+$/.test(text);
export const looksLikeId = (text: string) => isAddress(text) || isDirectoryId(text);

type Search = (query: string) => Promise<PickOption[]>;

export function usePickOptions(search: Search, local?: PickOption[], selected?: PickOption[]) {
  const [query, setQuery] = useState<string | null>(null);
  const [result, setResult] = useState<{ term: string; items: PickOption[] } | null>(null);
  const term = query?.trim() ?? "";
  // Only multi-selects without local data request a first page on open.
  const request = query !== null && (term.length >= 2 || (!!selected && !local));
  useEffect(() => {
    if (!request) {
      setResult(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      search(term)
        .catch(() => [])
        .then(items => { if (!cancelled) setResult({ term, items }); });
    }, term ? 300 : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [request, term]); // eslint-disable-line react-hooks/exhaustive-deps
  const needle = term.toLowerCase();
  const matches = [...(selected ?? []), ...(local ?? [])].filter(option => !needle ||
    [option.label, option.detail, option.id].some(s => s?.toLowerCase().includes(needle)));
  const remote = request && result?.term === term ? result.items : undefined;
  const seen = new Set<string>();
  const items = [...matches, ...(remote ?? [])]
    .filter(option => !seen.has(option.id) && Boolean(seen.add(option.id)))
    .slice(0, selected ? 200 + selected.length : 100);
  const options = items.map(({ id, label, detail }) => ({ value: id, label, detail }));
  return { items, options, onSearch: setQuery, loading: request && !remote };
}

export function Picker({ label, text, selectedId, placeholder, local, search, onPick, acceptTyped }: {
  label: string;
  text: string;
  selectedId?: string;
  placeholder: string;
  local?: PickOption[];
  search: Search;
  onPick: (option: PickOption) => void;
  acceptTyped?: (text: string) => boolean;
}) {
  const { items, ...lookup } = usePickOptions(search, local);
  return <div className="ca-picker">
    <span>{label}</span>
    <Dropdown {...lookup} label={label} value={selectedId ?? text} display={text} placeholder={placeholder} acceptTyped={acceptTyped}
      onChange={id => {
        const item = items.find(option => option.id === id);
        if (item) onPick(item);
        else if (acceptTyped?.(id)) onPick({ id, label: id });
      }} />
  </div>;
}
