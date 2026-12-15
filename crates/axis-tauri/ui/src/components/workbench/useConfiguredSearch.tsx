import { useEffect, useState } from "react";

export function useConfiguredSearch(policyId: string) {
  const [query, setQuery] = useState("");
  useEffect(() => setQuery(""), [policyId]);
  const needle = query.trim().toLowerCase();
  const searchField = (
    <div className="device-toolbar">
      <input
        type="search"
        className="axis-input"
        style={{ flex: "1 1 14rem", minWidth: 0 }}
        aria-label="Search configured settings"
        placeholder="Search configured settings by name, value or Graph ID"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {query && <button type="button" className="axis-btn" onClick={() => setQuery("")}>Clear</button>}
    </div>
  );
  return { needle, searchField };
}
