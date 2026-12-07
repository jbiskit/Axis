import { useEffect, useState } from "react";
import "../../styles/ca-viewer.css";

export type PickOption = { id: string; label: string; detail?: string };
export const looksLikeId = (text: string) => text.includes("@") || /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(text);

/** Type to filter: local options match on name, `search` adds tenant matches from Graph. */
export function Picker({
  label,
  text,
  placeholder,
  local = [],
  search,
  onPick,
}: {
  label: string;
  text: string;
  placeholder: string;
  local?: PickOption[];
  search: (query: string) => Promise<PickOption[]>;
  onPick: (option: PickOption) => void;
}) {
  const [query, setQuery] = useState<string | null>(null);
  const [remote, setRemote] = useState<PickOption[]>([]);
  const typed = query ?? "";
  useEffect(() => {
    if (query === null || typed.trim().length < 2) {
      setRemote([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      search(typed.trim())
        .then((found) => !cancelled && setRemote(found))
        .catch(() => !cancelled && setRemote([]));
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [typed, query === null]); // eslint-disable-line react-hooks/exhaustive-deps
  const needle = typed.trim().toLowerCase();
  const seen = new Set<string>();
  const options = [...local.filter((option) => !needle || `${option.label} ${option.detail ?? ""}`.toLowerCase().includes(needle)), ...remote]
    .filter((option) => !seen.has(option.id) && Boolean(seen.add(option.id)))
    .slice(0, 100);
  const pick = (option: PickOption) => {
    onPick(option);
    setQuery(null);
  };
  return (
    <div className="ca-picker">
      <span>{label}</span>
      <input
        className="axis-input"
        aria-label={label}
        value={query ?? text}
        placeholder={text || placeholder}
        onFocus={() => setQuery("")}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && options[0]) pick(options[0]);
          if (event.key === "Escape") setQuery(null);
        }}
        onBlur={() => {
          // A typed UPN or id still works without picking from the list.
          if (query && looksLikeId(query.trim())) onPick({ id: query.trim(), label: query.trim() });
          setQuery(null);
        }}
      />
      {query !== null && options.length ? (
        <ul className="ca-picker-list" role="listbox">
          {options.map((option) => (
            <li key={option.id}>
              <button type="button" onMouseDown={(event) => (event.preventDefault(), pick(option))}>
                <span>{option.label}</span>
                {option.detail ? <span className="muted">{option.detail}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
