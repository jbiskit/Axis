import { useCallback, useMemo, useState } from "react";
import { refreshDeployment, useDeploymentSummary } from "./workbench/DeploymentStatus";
import type { CatalogPolicySummary } from "../types/inventory";
import { BrowseCatalogPanel } from "./BrowseCatalogPanel";
import { useSettingUsage } from "../hooks/useSettingUsage";
import { GraphObjectInspector } from "./workbench/GraphObjectInspector";
import { PageHeader, RefreshIcon } from "./ui/PageChrome";
import { settingsCatalogPlatformFromScope } from "../lib/catalog";
import { matchesCatalogPolicyFilters, compareCatalogPolicy, sortRows, type AssignedFilter, type CatalogPolicySortKey, type ColumnSort } from "../lib/listSelection";
import { INTUNE_PLATFORM_LABELS, SETTINGS_CATALOG_PLATFORMS, matchesIntunePlatform, platformDisplayName, type IntunePlatform } from "../lib/platforms";
import { hrefWithParam, navigate } from "../lib/route";
import { WriteActionButton } from "../lib/readOnly";
import { withTransientItem } from "../lib/duplicateObject";
import { useNativeJsonImport } from "./workbench/NativeJsonImportDialog";
import {
  BulkListActions,
  listTargetProps,
  ObjectListMenuHost,
} from "./workbench/ObjectListMenu";
import { InspectorWithDocumentTabs } from "./workbench/DocumentTabs";
import {
  BulkAssignBar,
  AssignmentsDialog,
  SelectCheckbox,
  useCheckedIds,
} from "./workbench/PolicyBulkAssign";
import { IncompleteBanner, InspectorEmpty, InspectorErrorBoundary, SearchableTable, SortableTh, formatRelative, useColumnSort, useListSearchState, WorkspaceSplit } from "./workbench/shared";

export function SettingsCatalogWorkbench({
  platform,
  policies,
  loading,
  error,
  truncated,
  selectedId,
  search,
  pathname,
  onRefresh,
}: {
  platform: IntunePlatform | null;
  policies: CatalogPolicySummary[];
  loading: boolean;
  error: string | null;
  truncated?: boolean;
  selectedId: string | null;
  search: URLSearchParams;
  pathname: string;
  onRefresh: () => void;
}) {
  const catalogPlatform = settingsCatalogPlatformFromScope(platform);
  const searching = pathname === "/intune/settings";
  const browsing = pathname.endsWith("browse") || searching;
  const scope = browsing ? catalogPlatform : platform;
  function refreshPolicies() {
    refreshDeployment("configurationPolicy");
    onRefresh();
  }
  const usage = useSettingUsage("current", searching);
  const { query, setQuery, assignedFilter, setAssignedFilter } = useListSearchState();
  const { sort, toggle: toggleSort } = useColumnSort<CatalogPolicySortKey>("name");
  const scoped = useMemo(() => policies.filter(item => scope
    ? matchesIntunePlatform(item.platforms, scope)
    : SETTINGS_CATALOG_PLATFORMS.some(os => matchesIntunePlatform(item.platforms, os))
  ), [policies, scope]);
  const [overlay, setOverlay] = useState<CatalogPolicySummary | null>(null);
  const listed = useMemo(() => withTransientItem(scoped, overlay), [overlay, scoped]);
  const filtered = useMemo(() => {
    const rows = listed.filter((item) =>
      matchesCatalogPolicyFilters(item, query, assignedFilter, "all"),
    );
    return sortRows(rows, sort.dir, (a, b) => compareCatalogPolicy(a, b, sort.key));
  }, [assignedFilter, listed, query, sort]);

  const selected = filtered.find((item) => item.id === selectedId) ?? listed.find((item) => item.id === selectedId) ?? policies.find((item) => item.id === selectedId);
  const filteredIds = useMemo(() => filtered.map((item) => item.id), [filtered]);
  const selection = useCheckedIds(filteredIds);
  const checkedPolicies = filtered.filter((item) => selection.checkedIds.has(item.id));
  const bulkPolicies = filtered.filter((item) => selection.bulkTargetIds.includes(item.id));
  const showBulk = selection.bulkEditorOpen && bulkPolicies.length > 0;
  const bulkDelete = (
    <BulkListActions
      targets={checkedPolicies.map((item) => ({
        id: item.id,
        title: item.name,
        kind: "configurationPolicy",
      }))}
      onDeleted={(deleted) => {
        if (deleted.some((target) => target.id === overlay?.id)) setOverlay(null);
        if (deleted.some((target) => target.id === selectedId)) selectPolicy("");
        selection.clear();
        onRefresh();
      }}
    />
  );
  const titleFor = useCallback(
    (id: string) =>
      listed.find((item) => item.id === id)?.name ??
      policies.find((item) => item.id === id)?.name ??
      id,
    [listed, policies],
  );
  const selectPolicy = (id: string) => navigate(hrefWithParam(pathname, search, "policy", id || null));
  const catalogImport = useNativeJsonImport({
    title: "Settings Catalog",
    description:
      "Import Axis pack JSON (file or paste). Settings Catalog policies are created unassigned in this tenant.",
    acceptKinds: ["catalogPolicy"],
    onImported: (created) => {
      setOverlay({
        id: created.id,
        name: created.displayName,
        isAssigned: false,
      });
      window.setTimeout(() => onRefresh(), 0);
    },
  });
  const importButton = (
    <WriteActionButton type="button" className="axis-btn" onClick={() => catalogImport.openDialog()}>
      Import
    </WriteActionButton>
  );
  const loadedLimitBanner = truncated ? (
    <IncompleteBanner>
      Filter and select all apply to loaded Settings Catalog rows. Axis keeps at most 500 items from Graph for this list.
    </IncompleteBanner>
  ) : null;

  function setPlatform(next: "windows" | "macos") {
    navigate(hrefWithParam(pathname, search, "platform", next));
  }

  const platformSwitcher = (
    <div className="tab-row">
      {SETTINGS_CATALOG_PLATFORMS.map((slug) => (
        <button
          key={slug}
          type="button"
          className={`tab-btn${catalogPlatform === slug ? " active" : ""}`}
          onClick={() => setPlatform(slug)}
        >
          {INTUNE_PLATFORM_LABELS[slug]}
        </button>
      ))}
    </div>
  );

  if (!catalogPlatform) {
    return (
      <PageHeader title={searching ? "Settings search" : browsing ? "Add settings" : "Settings Catalog"}
        platformChips={!browsing} actions={browsing ? platformSwitcher : undefined}
        description="Choose Windows or macOS to browse settings." />
    );
  }

  if (browsing) {
    const refresh = () => {
      onRefresh();
      if (searching) usage.refresh();
    };
    const refreshing = loading || (searching && usage.loading);
    return (
      <div className="catalog-workbench">
        <div className="catalog-workbench-head">
          <PageHeader
            title={searching ? "Settings search" : "Add settings"}
            platformChips={false}
            description={searching
              ? "Search the Settings Catalog, see which tenant policies configure a setting, or queue values for a new or existing policy."
              : "Add settings from the Intune catalog to a new or existing freeform policy. One policy cannot mix Windows and macOS."}
            onRefresh={refresh}
            refreshing={refreshing}
            actions={
              <div className="device-actions">
                {platformSwitcher}
                <button type="button" className="axis-btn" onClick={refresh} disabled={refreshing}>
                  {refreshing ? "Refreshing…" : "Refresh"}
                </button>
              </div>
            }
          />
          {error ? <div className="axis-alert axis-alert-danger">{error}</div> : null}
        </div>
        <BrowseCatalogPanel
          key={`${pathname}:${catalogPlatform}`}
          usage={searching ? usage : undefined}
          platform={catalogPlatform}
          policies={scoped}
          focusSettingId={searching ? null : search.get("setting")}
          focusCategoryId={search.get("category")}
          focusQuery={search.get("q")}
          onFocusHandled={() => {
            const next = new URLSearchParams(search);
            next.delete("setting");
            next.delete("category");
            next.delete("q");
            const query = next.toString();
            navigate(query ? `/intune/policies/browse?${query}` : "/intune/policies/browse");
          }}
          onPolicyCreated={(id) => {
            onRefresh();
            const next = new URLSearchParams(search);
            next.set("platform", catalogPlatform);
            next.set("policy", id);
            navigate(`/intune/policies/settings-catalog?${next.toString()}`);
          }}
          onSettingsAdded={(id) => {
            onRefresh();
            navigate(hrefWithParam("/intune/policies/settings-catalog", search, "policy", id));
          }}
        />
      </div>
    );
  }

  return (
    <>
    <WorkspaceSplit
      master={
        <ObjectListMenuHost
          onDuplicated={(created) => {
            setOverlay({ id: created.id, name: created.title, isAssigned: false });
            selectPolicy(created.id);
            onRefresh();
          }}
          onMetadataUpdated={(updated) => {
            setOverlay({
              id: updated.id,
              name: updated.title,
              description: updated.description,
              isAssigned: selected?.isAssigned,
            });
            onRefresh();
          }}
          onDeleted={(target) => {
            if (overlay?.id === target.id) setOverlay(null);
            if (selectedId === target.id) selectPolicy("");
            onRefresh();
          }}
        >
          <div className="stack catalog-policy-list">
            <PageHeader
              title={<>Settings Catalog{!error && (!loading || listed.length > 0) && (
                <span className="catalog-count">
                  {filtered.length === listed.length ? listed.length : filtered.length + " of " + listed.length}
                </span>
              )}</>}
              onRefresh={refreshPolicies}
              refreshing={loading}
              actions={
                <div className="device-actions">
                  {importButton}
                  <button type="button" className="axis-btn axis-btn-icon" onClick={refreshPolicies} disabled={loading}
                    aria-label="Refresh policies" title={loading ? "Refreshing…" : "Refresh policies"}>
                    <RefreshIcon />
                  </button>
                </div>
              }
            />
            {error ? <div className="axis-alert axis-alert-danger">{error}</div> : null}
            {loadedLimitBanner}
            <BulkAssignBar
              count={checkedPolicies.length}
              onEdit={selection.openBulkEditor}
              onClear={selection.clear}
              extra={bulkDelete}
            />
            <TenantPolicyTable
              items={filtered}
              loadedCount={listed.length}
              query={query}
              onQueryChange={setQuery}
              assignedFilter={assignedFilter}
              onAssignedFilterChange={setAssignedFilter}
              loading={loading}
              selectedId={selected?.id ?? null}
              onSelect={(id) => navigate(hrefWithParam(pathname, search, "policy", id))}
              checkedIds={selection.checkedIds}
              allSelected={selection.allSelected}
              onToggle={selection.toggle}
              onToggleAll={selection.toggleAll}
              sort={sort}
              onSort={toggleSort}
            />
          </div>
        </ObjectListMenuHost>
      }
      inspector={
        <InspectorWithDocumentTabs
          selectedId={selected?.id ?? null}
          titleFor={titleFor}
          onSelect={selectPolicy}
          onClear={() => selectPolicy("")}
          empty={
            <InspectorEmpty label="Select a Settings Catalog policy to edit settings and assignments in this workspace. Close clears the selection and stays here." />
          }
        >
          {({ closeActive }) =>
            selected ? (
              <InspectorErrorBoundary>
                <GraphObjectInspector
                  key={selected.id}
                  kind="configurationPolicy"
                  id={selected.id}
                  fallbackTitle={selected.name}
                  onClose={closeActive}
                />
              </InspectorErrorBoundary>
            ) : null
          }
        </InspectorWithDocumentTabs>
      }
    />
    <AssignmentsDialog
      open={showBulk}
      kind="configurationPolicy"
      policies={bulkPolicies}
      onClose={selection.closeBulkEditor}
      onSaved={() => {
        onRefresh();
        selection.clear();
      }}
    />
    {catalogImport.dialog}
    </>
  );
}

function TenantPolicyTable({
  items,
  loadedCount,
  query,
  onQueryChange,
  assignedFilter,
  onAssignedFilterChange,
  loading,
  onSelect,
  selectedId,
  checkedIds,
  allSelected,
  onToggle,
  onToggleAll,
  sort,
  onSort,
}: {
  items: CatalogPolicySummary[];
  loadedCount: number;
  query: string;
  onQueryChange: (value: string) => void;
  assignedFilter: AssignedFilter;
  onAssignedFilterChange: (value: AssignedFilter) => void;
  loading: boolean;
  onSelect: (id: string) => void;
  selectedId?: string | null;
  checkedIds: ReadonlySet<string>;
  allSelected: boolean;
  onToggle: (id: string) => void;
  onToggleAll: () => void;
  sort: ColumnSort<CatalogPolicySortKey>;
  onSort: (key: CatalogPolicySortKey) => void;
}) {
  const selectedCount = items.filter((item) => checkedIds.has(item.id)).length;
  const policyStatus = useDeploymentSummary("configurationPolicy", loadedCount > 0);
  return (
    <>
    {policyStatus.notice}
    <SearchableTable
      query={query}
      onQueryChange={onQueryChange}
      assignedFilter={assignedFilter}
      onAssignedFilterChange={onAssignedFilterChange}
      countLabel=""
      placeholder="Search policies…"
    >
      <table className="axis-table inventory-table">
        <thead>
          <tr>
            <th className="axis-table-check">
              <SelectCheckbox
                checked={allSelected}
                indeterminate={selectedCount > 0 && !allSelected}
                disabled={items.length === 0}
                label="Select all filtered policies"
                onChange={onToggleAll}
              />
            </th>
            <SortableTh column="name" label="Name" sort={sort} onSort={onSort} />
            <SortableTh column="platform" label="Platform" sort={sort} onSort={onSort} className="col-secondary" />
            <SortableTh column="settings" label="Settings" sort={sort} onSort={onSort} className="col-secondary" />
            <SortableTh column="assigned" label="Assigned" sort={sort} onSort={onSort} />
            <SortableTh column="family" label="Family" sort={sort} onSort={onSort} className="col-context" />
            <SortableTh column="modified" label="Last modified" sort={sort} onSort={onSort} className="col-secondary" />
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr
              key={item.id}
              className={`row-link${selectedId === item.id ? " selected" : ""}`}
              onClick={() => onSelect(item.id)}
              {...listTargetProps(item.id, item.name, "configurationPolicy")}
            >
              <td className="axis-table-check">
                <SelectCheckbox
                  checked={checkedIds.has(item.id)}
                  label={`Select ${item.name}`}
                  onChange={() => onToggle(item.id)}
                />
              </td>
              <td><span className="list-name" title={item.name}>{item.name}</span>{policyStatus.line(item.id)}</td>
              <td className="muted col-secondary">{platformDisplayName(item.platforms) || "—"}</td>
              <td className="muted col-secondary">{item.settingCount ?? "—"}</td>
              <td className="muted">{item.isAssigned ? "Yes" : "No"}</td>
              <td className="muted col-context">{item.templateFamily ?? "none"}</td>
              <td className="muted col-secondary">{formatRelative(item.lastModifiedDateTime)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!loading && items.length === 0 ? <p className="muted" style={{ padding: "1rem" }}>No policies.</p> : null}
    </SearchableTable>
    </>
  );
}
