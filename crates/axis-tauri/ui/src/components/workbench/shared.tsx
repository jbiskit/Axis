import {
  Fragment,
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  Component,
  type ErrorInfo,
} from "react";
import type { AssignedFilter, ColumnSort, ListFilterOption } from "../../lib/listSelection";
import { requestObjectRefresh } from "../../lib/inspectorCache";
import { useHeaderRefreshMenu } from "../ui/ContextMenu";
import { PageHeader } from "../ui/PageChrome";
import { SelectCheckbox } from "./PolicyBulkAssign";

export function useListSearchState() {
  const [query, setQuery] = useState("");
  const [assignedFilter, setAssignedFilter] = useState<AssignedFilter>("all");
  const [platformFilter, setPlatformFilter] = useState("all");
  return { query, setQuery, assignedFilter, setAssignedFilter, platformFilter, setPlatformFilter };
}

const DESC_FIRST_SORT_KEYS = new Set(["modified", "lastCheckIn", "created", "lastContact", "failed", "errors", "privileged"]);

export function useColumnSort<K extends string>(initialKey: K) {
  const [sort, setSort] = useState<ColumnSort<K>>(() => ({
    key: initialKey,
    dir: DESC_FIRST_SORT_KEYS.has(initialKey) ? "desc" : "asc",
  }));
  const toggle = useCallback((key: K) => {
    setSort((current) => {
      if (current.key === key) {
        return { key, dir: current.dir === "asc" ? "desc" : "asc" };
      }
      return { key, dir: DESC_FIRST_SORT_KEYS.has(key) ? "desc" : "asc" };
    });
  }, []);
  return { sort, toggle };
}

export function SortableTh<K extends string>({
  column,
  label,
  sort,
  onSort,
  className,
}: {
  column: K;
  label: string;
  sort: ColumnSort<K>;
  onSort: (key: K) => void;
  className?: string;
}) {
  const active = sort.key === column;
  const ariaSort: "ascending" | "descending" | "none" = active
    ? sort.dir === "asc"
      ? "ascending"
      : "descending"
    : "none";
  return (
    <th aria-sort={ariaSort} className={className}>
      <button
        type="button"
        className="axis-th-sort"
        data-active={active ? "true" : "false"}
        onClick={() => onSort(column)}
      >
        {label}
        {active ? (
          <span className="axis-th-sort-mark" aria-hidden>
            {sort.dir === "asc" ? "▲" : "▼"}
          </span>
        ) : null}
      </button>
    </th>
  );
}

export function formatRelative(iso?: string | null): string {
  if (!iso) return "—";
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return "—";
  const delta = Date.now() - then;
  const minutes = Math.floor(delta / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString();
}

export function IncompleteBanner({ children }: { children: ReactNode }) {
  return <div className="axis-alert axis-alert-warning">{children}</div>;
}

export function CapabilityStub({
  title,
  description,
  reason,
}: {
  title: string;
  description: string;
  reason: string;
}) {
  return (
    <div className="stack">
      <PageHeader title={title} description={description} />
      <div className="axis-panel axis-panel-padded">
        <p style={{ margin: 0, fontWeight: 500 }}>Not available in this desktop pass</p>
        <p className="muted" style={{ margin: "0.5rem 0 0", fontSize: "0.8125rem", lineHeight: 1.45 }}>
          {reason}
        </p>
      </div>
    </div>
  );
}

export function WorkspaceSplit({
  master,
  inspector,
  inspectorPrimary = false,
  widthKey = INSPECTOR_WIDTH_KEY,
  maxShare = INSPECTOR_MAX_SHARE,
  minListWidth = LIST_MIN_WIDTH,
}: {
  master: ReactNode;
  widthKey?: string;
  maxShare?: number;
  minListWidth?: number;
  inspector?: ReactNode | null;
  /** Give the inspector the majority width (list shrinks). Used when a device is selected. */
  inspectorPrimary?: boolean;
}) {
  const showInspector = inspector != null;
  const splitRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number | null>(() => readInspectorWidth(widthKey));
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    // Tabbed inspectors can stay mounted with just a placeholder after the last tab closes.
    if (expanded && (!inspector || splitRef.current?.querySelector(":scope > .workspace-inspector > .inspector-empty:only-child"))) {
      setExpanded(false);
    }
  }, [expanded, inspector]);
  const clamp = (px: number) => {
    const total = splitRef.current?.clientWidth ?? 1600;
    const listMin = Math.min(total / 2, minListWidth);
    return Math.round(Math.min(Math.max(px, INSPECTOR_MIN_WIDTH), total * maxShare, total - listMin));
  };
  const save = (px: number | null) => {
    setWidth(px);
    try {
      if (px == null) localStorage.removeItem(widthKey);
      else localStorage.setItem(widthKey, String(px));
    } catch {
      // Width is a convenience; without storage it lasts until the window closes.
    }
  };
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    const split = splitRef.current;
    if (!split || event.button !== 0 || expanded) return;
    event.preventDefault();
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    const right = split.getBoundingClientRect().right;
    let latest = width;
    const move = (moveEvent: globalThis.PointerEvent) => {
      latest = clamp(right - moveEvent.clientX);
      setWidth(latest);
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", up);
      save(latest);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", up);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (expanded || event.target !== event.currentTarget) return;
    const current = splitRef.current?.querySelector(".workspace-inspector")?.clientWidth ?? width ?? 480;
    if (event.key === "ArrowLeft") save(clamp(current + 32));
    else if (event.key === "ArrowRight") save(clamp(current - 32));
    else return;
    event.preventDefault();
  };
  // A chosen width applies to the push layout; inspector-primary surfaces keep their own sizing.
  const sized = showInspector && !inspectorPrimary && width != null && !expanded;
  return (
    <div
      ref={splitRef}
      className={`workspace-split${inspectorPrimary && showInspector ? " inspector-primary" : ""}${
        showInspector ? "" : " inspector-hidden"
      }${showInspector && expanded ? " inspector-expanded" : ""}`}
    >
      <div className="workspace-master">{master}</div>
      {showInspector ? (
        <div
          className="workspace-resizer"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize inspector. Arrow keys change the width; double-click resets it."
          tabIndex={expanded ? -1 : 0}
          onPointerDown={onPointerDown}
          onKeyDown={onKeyDown}
          onDoubleClick={() => save(null)}
        >
          <button
            type="button"
            className="workspace-expand"
            aria-pressed={expanded}
            aria-label={expanded ? "Restore list and inspector" : "Expand inspector to full width"}
            title={expanded ? "Restore list" : "Expand inspector"}
            // Keep the click from starting a resize drag or a reset on the handle underneath.
            onPointerDown={(event) => event.stopPropagation()}
            onDoubleClick={(event) => event.stopPropagation()}
            onClick={() => setExpanded((value) => !value)}
          >
            <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {expanded ? (
                <path d="M4 14h6v6M3 21l7-7M20 10h-6V4M21 3l-7 7" />
              ) : (
                <path d="M15 3h6v6M21 3l-7 7M9 21H3v-6M3 21l7-7" />
              )}
            </svg>
          </button>
        </div>
      ) : null}
      {showInspector ? (
        <aside
          className="workspace-inspector"
          style={sized ? {
            flex: `0 0 ${width}px`,
            maxWidth: `min(${maxShare * 100}%, max(50%, 100% - ${minListWidth}px))`,
          } : undefined}
        >
          {inspector}
        </aside>
      ) : null}
    </div>
  );
}

const INSPECTOR_WIDTH_KEY = "axis.inspectorWidth";
const INSPECTOR_MIN_WIDTH = 320;
const LIST_MIN_WIDTH = 340;
const INSPECTOR_MAX_SHARE = 0.7;

function readInspectorWidth(key: string): number | null {
  try {
    const value = Number(localStorage.getItem(key));
    return Number.isFinite(value) && value >= INSPECTOR_MIN_WIDTH ? value : null;
  } catch {
    return null;
  }
}

export function InspectorEmpty({ label }: { label: string }) {
  return (
    <div className="inspector-empty">
      <p className="muted" style={{ margin: 0, fontSize: "0.8125rem", lineHeight: 1.45 }}>
        {label}
      </p>
    </div>
  );
}

export class InspectorErrorBoundary extends Component<
  { children: ReactNode },
  { message: string | null }
> {
  state = { message: null as string | null };

  static getDerivedStateFromError(error: Error): { message: string } {
    return { message: error.message || "Inspector failed." };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Inspector crashed", error, info.componentStack);
  }

  render() {
    if (this.state.message) {
      return (
        <div className="stack" style={{ padding: "1rem" }}>
          <div className="axis-alert axis-alert-danger">
            This inspector crashed: {this.state.message}
          </div>
          <button
            type="button"
            className="axis-btn"
            onClick={() => this.setState({ message: null })}
          >
            Try again
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export function MetaEditor({
  title,
  incomplete,
  rows,
}: {
  title: string;
  incomplete: string;
  rows: Array<{ label: string; value: ReactNode }>;
}) {
  return (
    <div className="stack">
      <IncompleteBanner>{incomplete}</IncompleteBanner>
      <section className="axis-panel" style={{ padding: "0.85rem" }}>
        <h2 style={{ margin: "0 0 0.75rem", fontSize: "0.95rem" }}>{title}</h2>
        <dl className="meta-grid">
          {rows.map((row) => (
            <div key={row.label}>
              <dt>{row.label}</dt>
              <dd>{row.value ?? "—"}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}

export type CompactListItem = {
  id: string;
  title: string;
  meta?: string;
  group?: string;
  kind?: string;
  /** When false, the row stays visible but is omitted from multi-select. */
  selectable?: boolean;
};

export function SearchableTable({
  query,
  onQueryChange,
  countLabel,
  placeholder = "Search…",
  assignedFilter,
  onAssignedFilterChange,
  platformFilter,
  onPlatformFilterChange,
  platformOptions,
  showPlatformFilter = false,
  secondaryFilter,
  filters,
  children,
}: {
  query: string;
  onQueryChange: (value: string) => void;
  countLabel: string;
  placeholder?: string;
  assignedFilter?: AssignedFilter;
  onAssignedFilterChange?: (value: AssignedFilter) => void;
  platformFilter?: string;
  onPlatformFilterChange?: (value: string) => void;
  platformOptions?: ListFilterOption[];
  showPlatformFilter?: boolean;
  secondaryFilter?: {
    label: string;
    value: string;
    onChange: (value: string) => void;
    options: ListFilterOption[];
  };
  /** Extra dropdown filters (State, Tag, Join type, …). */
  filters?: Array<{
    label: string;
    value: string;
    onChange: (value: string) => void;
    options: ListFilterOption[];
  }>;
  children: ReactNode;
}) {
  return (
    <div className="stack searchable-table">
      <ListSearchToolbar
        query={query}
        onQueryChange={onQueryChange}
        countLabel={countLabel}
        placeholder={placeholder}
        assignedFilter={assignedFilter}
        onAssignedFilterChange={onAssignedFilterChange}
        platformFilter={platformFilter}
        onPlatformFilterChange={onPlatformFilterChange}
        platformOptions={platformOptions}
        showPlatformFilter={showPlatformFilter}
        secondaryFilter={secondaryFilter}
        filters={filters}
      />
      <section className="axis-panel">
        {children}
      </section>
    </div>
  );
}

export function ListSearchToolbar({
  query,
  onQueryChange,
  countLabel,
  placeholder = "Search…",
  assignedFilter,
  onAssignedFilterChange,
  platformFilter,
  onPlatformFilterChange,
  platformOptions,
  showPlatformFilter = false,
  secondaryFilter,
  filters,
  extra,
}: {
  query: string;
  onQueryChange: (value: string) => void;
  countLabel?: string;
  placeholder?: string;
  assignedFilter?: AssignedFilter;
  onAssignedFilterChange?: (value: AssignedFilter) => void;
  platformFilter?: string;
  onPlatformFilterChange?: (value: string) => void;
  platformOptions?: ListFilterOption[];
  showPlatformFilter?: boolean;
  secondaryFilter?: {
    label: string;
    value: string;
    onChange: (value: string) => void;
    options: ListFilterOption[];
  };
  filters?: Array<{
    label: string;
    value: string;
    onChange: (value: string) => void;
    options: ListFilterOption[];
  }>;
  /** Custom filter controls (e.g. a multi-select), placed after the dropdowns. */
  extra?: ReactNode;
}) {
  const extraFilters = [
    ...(secondaryFilter ? [secondaryFilter] : []),
    ...(filters ?? []),
  ];
  return (
    <div className="device-toolbar">
      <label className="device-field">
        Search
        <input
          className="axis-input"
          value={query}
          placeholder={placeholder}
          onChange={(event) => onQueryChange(event.target.value)}
        />
      </label>
      {onAssignedFilterChange && assignedFilter != null ? (
        <label className="device-field device-field-filter">
          Assigned
          <select
            className="axis-input"
            value={assignedFilter}
            onChange={(event) => onAssignedFilterChange(event.target.value as AssignedFilter)}
          >
            <option value="all">All</option>
            <option value="assigned">Assigned</option>
            <option value="unassigned">Unassigned</option>
          </select>
        </label>
      ) : null}
      {showPlatformFilter && onPlatformFilterChange && platformFilter != null ? (
        <label className="device-field device-field-filter">
          Platform
          <select
            className="axis-input"
            value={platformFilter}
            onChange={(event) => onPlatformFilterChange(event.target.value)}
          >
            {(platformOptions ?? [{ value: "all", label: "All" }]).map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {extraFilters.map((filter) => (
        <label key={filter.label} className="device-field device-field-filter">
          {filter.label}
          <select
            className="axis-input"
            value={filter.value}
            onChange={(event) => filter.onChange(event.target.value)}
          >
            {filter.options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      ))}
      {extra}
      {countLabel ? (
        <p className="muted" style={{ margin: 0, fontSize: "0.6875rem", alignSelf: "end" }}>
          {countLabel}
        </p>
      ) : null}
    </div>
  );
}

export function CompactObjectList({
  title,
  description,
  items,
  selectedId,
  onSelect,
  onRefresh,
  loading,
  error,
  actions,
  toolbar,
  checkedIds,
  onToggleChecked,
  query,
  onQueryChange,
  countLabel,
  searchPlaceholder,
  assignedFilter,
  onAssignedFilterChange,
  platformFilter,
  onPlatformFilterChange,
  platformOptions,
  showPlatformFilter,
  allSelected,
  onToggleAll,
  selectAllIndeterminate,
  selectAllDisabled,
  selectAllLabel,
  secondaryFilter,
  filters,
  objectKind,
}: {
  title: string;
  description?: string;
  items: CompactListItem[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onRefresh?: () => void;
  loading?: boolean;
  error?: string | null;
  actions?: ReactNode;
  toolbar?: ReactNode;
  checkedIds?: ReadonlySet<string>;
  onToggleChecked?: (id: string) => void;
  query?: string;
  onQueryChange?: (value: string) => void;
  countLabel?: string;
  searchPlaceholder?: string;
  assignedFilter?: AssignedFilter;
  onAssignedFilterChange?: (value: AssignedFilter) => void;
  platformFilter?: string;
  onPlatformFilterChange?: (value: string) => void;
  platformOptions?: ListFilterOption[];
  showPlatformFilter?: boolean;
  allSelected?: boolean;
  onToggleAll?: () => void;
  selectAllIndeterminate?: boolean;
  selectAllDisabled?: boolean;
  selectAllLabel?: string;
  secondaryFilter?: {
    label: string;
    value: string;
    onChange: (value: string) => void;
    options: ListFilterOption[];
  };
  filters?: Array<{
    label: string;
    value: string;
    onChange: (value: string) => void;
    options: ListFilterOption[];
  }>;
  objectKind?: string;
}) {
  const refreshAll = onRefresh
    ? () => {
        onRefresh();
        if (selectedId) requestObjectRefresh(selectedId);
      }
    : undefined;
  const refreshMenu = useHeaderRefreshMenu(refreshAll, loading);
  return (
    <div className="device-list-compact">
      <div
        className="device-inspector-head"
        title={onRefresh ? "Right-click to refresh all" : undefined}
        onContextMenu={refreshMenu.onContextMenu}
      >
        <div>
          <h1 style={{ fontSize: "0.95rem" }}>{title}</h1>
          {description ? (
            <p className="muted" style={{ margin: "0.2rem 0 0", fontSize: "0.6875rem" }}>
              {description}
            </p>
          ) : null}
        </div>
        <div className="device-actions">
          {actions}
          {onRefresh ? (
            <button type="button" className="axis-btn" onClick={refreshAll} disabled={loading}>
              {loading ? "Refreshing…" : "Refresh"}
            </button>
          ) : null}
        </div>
        {refreshMenu.menuNode}
      </div>
      {toolbar}
      {onQueryChange != null && query != null ? (
        <ListSearchToolbar
          query={query}
          onQueryChange={onQueryChange}
          countLabel={countLabel}
          placeholder={searchPlaceholder}
          assignedFilter={assignedFilter}
          onAssignedFilterChange={onAssignedFilterChange}
          platformFilter={platformFilter}
          onPlatformFilterChange={onPlatformFilterChange}
          platformOptions={platformOptions}
          showPlatformFilter={showPlatformFilter}
          secondaryFilter={secondaryFilter}
          filters={filters}
        />
      ) : null}
      {error ? <div className="axis-alert axis-alert-danger">{error}</div> : null}
      {loading && items.length === 0 ? (
        <p className="muted">Loading…</p>
      ) : items.length === 0 ? (
        <p className="muted">
          {query?.trim() ||
          (assignedFilter != null && assignedFilter !== "all") ||
          (showPlatformFilter && platformFilter != null && platformFilter !== "all") ||
          (secondaryFilter != null && secondaryFilter.value !== "all") ||
          (filters?.some((filter) => filter.value !== "all") ?? false)
            ? "No matching items."
            : "No items."}
        </p>
      ) : (
        <ul className="device-card-list">
          {onToggleAll && checkedIds ? (
            <li className="device-card-row">
              <SelectCheckbox
                checked={Boolean(allSelected)}
                indeterminate={Boolean(selectAllIndeterminate)}
                disabled={selectAllDisabled}
                label={selectAllLabel ?? "Select all shown"}
                onChange={onToggleAll}
              />
              <p className="muted" style={{ margin: 0, fontSize: "0.6875rem", alignSelf: "center" }}>
                Select all shown
              </p>
            </li>
          ) : null}
          {items.map((item, index) => (
            <Fragment key={item.id}>
              {item.group && item.group !== items[index - 1]?.group ? (
                <li className="device-card-group">{item.group}</li>
              ) : null}
              <li
                className={onToggleChecked ? "device-card-row" : undefined}
                {...(item.kind ?? objectKind
                  ? {
                      "data-list-id": item.id,
                      "data-list-title": item.title,
                      "data-list-kind": item.kind ?? objectKind,
                    }
                  : {})}
              >
                {onToggleChecked && checkedIds && item.selectable !== false ? (
                  <SelectCheckbox
                    checked={checkedIds.has(item.id)}
                    label={`Select ${item.title}`}
                    onChange={() => onToggleChecked(item.id)}
                  />
                ) : null}
                <button
                  type="button"
                  className={`device-card${selectedId === item.id ? " selected" : ""}`}
                  onClick={() => onSelect(item.id)}
                >
                  <p className="device-card-name">{item.title}</p>
                  {item.meta ? <p className="device-card-meta">{item.meta}</p> : null}
                </button>
              </li>
            </Fragment>
          ))}
        </ul>
      )}
    </div>
  );
}
