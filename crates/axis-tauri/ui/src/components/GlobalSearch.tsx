import { useEffect, useMemo, useRef, useState } from "react";
import { navigate } from "../lib/route";
import { globalSearch, groupHits } from "../lib/globalSearch";
import { useTenantSearch } from "../hooks/useTenantSearch";

/** The `type:` values the search understands, surfaced as a hint. */
const SEARCH_TYPES = [
  "policy",
  "compliance",
  "configuration",
  "device",
  "app",
  "script",
  "autopilot",
  "profile",
  "update",
  "protection",
] as const;

export function GlobalSearch() {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [hintsOpen, setHintsOpen] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const showPanel = open && query.trim().length >= 2;
  const search = showPanel ? query.trim() : "";
  const { sources, loading, partial } = useTenantSearch(search);
  const hits = useMemo(() => globalSearch(search, sources), [search, sources]);
  const groups = useMemo(() => groupHits(hits), [hits]);
  // Incoming groups can move a highlighted result while the user is navigating.
  const activeIndex = Math.max(0, hits.findIndex((hit) => hit.id === activeId));

  useEffect(() => {
    setActiveId(null);
  }, [search]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
        setHintsOpen(false);
      }
    };
    window.addEventListener("mousedown", onPointer);
    return () => window.removeEventListener("mousedown", onPointer);
  }, [open]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function choose(href: string) {
    setOpen(false);
    setHintsOpen(false);
    setQuery("");
    inputRef.current?.blur();
    navigate(href);
  }

  function applyType(value: string) {
    setQuery(`type:${value} `);
    setHintsOpen(false);
    setOpen(true);
    inputRef.current?.focus();
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      setOpen(false);
      setHintsOpen(false);
      inputRef.current?.blur();
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveId(hits[Math.min(activeIndex + 1, hits.length - 1)]?.id ?? null);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveId(hits[Math.max(activeIndex - 1, 0)]?.id ?? null);
      return;
    }
    if (event.key === "Enter") {
      const hit = hits[activeIndex];
      if (hit) choose(hit.href);
    }
  }

  const showHints = hintsOpen && !showPanel;

  return (
    <div className={`shell-search${open || hintsOpen ? " is-open" : ""}`} ref={rootRef}>
      <div className="shell-search-field">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="M20 20l-3.5-3.5" />
        </svg>
        <input
          ref={inputRef}
          type="search"
          className="shell-search-input"
          placeholder="Search…"
          value={query}
          aria-label="Search devices, policies, and apps"
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
        />
        <button
          type="button"
          className={`shell-search-hint-toggle${hintsOpen ? " is-open" : ""}`}
          aria-label="Search filters"
          aria-expanded={hintsOpen}
          title="Search filters — type:policy, type:compliance, …"
          onClick={() => setHintsOpen((value) => !value)}
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 16v-4M12 8h.01" />
          </svg>
        </button>
        <kbd>Ctrl K</kbd>
      </div>

      {showHints ? (
        <div className="shell-search-panel shell-search-hints">
          <p className="shell-search-group-label">Filter by type</p>
          <p className="shell-search-hint-copy">
            Add a filter to narrow results, then keep typing to match a name.
          </p>
          <div className="shell-search-hint-chips">
            {SEARCH_TYPES.map((value) => (
              <button
                key={value}
                type="button"
                className="shell-search-chip"
                onClick={() => applyType(value)}
              >
                type:{value}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {showPanel ? (
        <div className="shell-search-panel" role="listbox">
          {hits.length === 0 && !loading && !partial ? (
            <p className="shell-search-empty">
              No matches. Try <code>type:policy</code>, <code>type:compliance</code>,{" "}
              <code>type:device</code>, <code>type:app</code>, or <code>type:script</code>.
            </p>
          ) : (
            groups.map((group) => (
              <div key={group.group} className="shell-search-group">
                <p className="shell-search-group-label">{group.group}</p>
                {group.hits.map((hit) => {
                  const index = hits.indexOf(hit);
                  return (
                    <button
                      key={hit.id}
                      type="button"
                      role="option"
                      aria-selected={index === activeIndex}
                      className={`shell-search-hit${index === activeIndex ? " is-active" : ""}`}
                      onMouseEnter={() => setActiveId(hit.id)}
                      onClick={() => choose(hit.href)}
                    >
                      <span className="shell-search-hit-title">{hit.title}</span>
                      {hit.meta ? <span className="shell-search-hit-meta">{hit.meta}</span> : null}
                    </button>
                  );
                })}
              </div>
            ))
          )}
          {loading || partial ? (
            <p className="shell-search-empty" role="status">
              {loading ? "Loading tenant matches…" : "Results may be incomplete. Some lists are unavailable or limited in size."}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
