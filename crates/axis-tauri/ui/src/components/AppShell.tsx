import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { NavIcon } from "./ui/NavIcon";
import type { NavItem } from "../types/inventory";
import type { SessionMode } from "../types/glance";
import type { ClientContainerStatus } from "../types/clientContainer";
import { ALL_NAV, NAV_MODULES, matchingNavItems, moduleForPath } from "../lib/nav";
import { navigate, type AppRoute } from "../lib/route";
import { moduleKey, recallRoute, rememberRoute } from "../lib/navMemory";
import { SHELL_BANNER_DISMISS_KEYS } from "../lib/readOnly";
import { useDensity, useTheme } from "../lib/theme";
import { AppSettingsView } from "./AppSettingsView";
import { ThrottleIndicator } from "./ThrottleIndicator";
import { GlobalSearch } from "./GlobalSearch";
import { TaskTracker } from "./TaskTracker";
import { ChatPanel } from "./ChatPanel";
import { useTenantChat } from "../lib/tenantChat";
import { popOutObject } from "../lib/popout";
import { openExternalUrl } from "../lib/tauri";

const APP_SETTINGS_PATH = "/intune/app-settings";
const SNOOZE_DAY_OPTIONS = [7, 14, 30] as const;

function SnoozeControl({
  busy,
  defaultDays,
  onSnooze,
}: {
  busy: boolean;
  defaultDays: number;
  onSnooze: (days: number) => void;
}) {
  const initial = SNOOZE_DAY_OPTIONS.includes(defaultDays as (typeof SNOOZE_DAY_OPTIONS)[number])
    ? defaultDays
    : 14;
  const [days, setDays] = useState(initial);
  return (
    <label className="shell-stale-snooze">
      <span className="muted">Don&apos;t remind for</span>
      <select
        className="axis-input"
        disabled={busy}
        value={days}
        onChange={(event) => setDays(Number(event.target.value))}
      >
        {SNOOZE_DAY_OPTIONS.map((option) => (
          <option key={option} value={option}>
            {option} days
          </option>
        ))}
      </select>
      <button
        type="button"
        className="axis-btn"
        disabled={busy}
        onClick={() => onSnooze(days)}
      >
        Snooze
      </button>
    </label>
  );
}

function ScopeBanner({
  variant,
  dismissKey,
  children,
}: {
  variant: "warning" | "info";
  dismissKey: string;
  children: ReactNode;
}) {
  const [dismissed, setDismissed] = useState(
    () => sessionStorage.getItem(dismissKey) === "1",
  );
  if (dismissed) return null;
  return (
    <div
      className={`shell-scope-banner is-${variant}`}
      role={variant === "warning" ? "alert" : "status"}
    >
      <div className="shell-scope-banner-icon" aria-hidden="true">
        {variant === "warning" ? (
          <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
            <line x1="12" y1="9" x2="12" y2="13" />
            <line x1="12" y1="17" x2="12.01" y2="17" />
          </svg>
        ) : (
          <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="16" x2="12" y2="12" />
            <line x1="12" y1="8" x2="12.01" y2="8" />
          </svg>
        )}
      </div>
      <div className="shell-scope-banner-text">{children}</div>
      <button
        type="button"
        className="shell-scope-banner-dismiss axis-btn axis-btn-ghost"
        onClick={() => {
          sessionStorage.setItem(dismissKey, "1");
          setDismissed(true);
        }}
      >
        Dismiss
      </button>
    </div>
  );
}

function containsPage(item: NavItem, page: string): boolean {
  return item.href === page || Boolean(item.children?.some((child) => containsPage(child, page)));
}

function NavBranch({
  item, page, depth = 0, expandRail,
}: {
  item: NavItem;
  page: string;
  depth?: number;
  expandRail?: () => void;
}) {
  const groupId = useId();
  const [disclosure, setDisclosure] = useState<{ page: string; open: boolean }>();
  const children = item.children ?? [];
  const planned = item.status === "planned";
  const expandable = !planned && children.length > 0;
  const active = containsPage(item, page);
  const defaultOpen = active || (page === "/intune" && item.href === "/intune/policies");
  const open = expandable && !expandRail && (disclosure?.page === page ? disclosure.open : defaultOpen);
  const current = active && (!open || (item.href === page && !children.some((child) => child.href === page)));
  const rowState = current ? " active" : active ? " ancestor" : "";
  const toggle = `${open ? "Collapse" : "Expand"} ${item.label}`;

  return (
    <div className={`shell-nav-branch${open ? " is-open" : ""}${active ? " is-current" : ""}`}>
      <div className="shell-nav-row">
        <button
          type="button"
          aria-label={item.label}
          aria-current={current ? "page" : undefined}
          className={`shell-nav-item${depth ? " nested" : ""}${rowState}${planned ? " disabled" : ""}`}
          disabled={planned}
          title={planned ? `${item.label} · Not in this desktop pass` : item.label}
          onClick={() => {
            if (expandable) {
              expandRail?.();
              setDisclosure({ page, open: true });
            }
            navigate(active ? item.href : recallRoute(item.href, item.href));
          }}
        >
          {depth === 0 && <NavIcon name={item.icon ?? "overview"} className="shell-nav-icon" />}
          <span className="shell-nav-label">{item.label}</span>
          {item.tag && <span className="shell-nav-tag">{item.tag}</span>}
        </button>
        {expandable && !expandRail && (
          <button type="button" className="shell-nav-toggle" aria-label={toggle} title={toggle}
            aria-controls={groupId} aria-expanded={open}
            onClick={(event) => {
              const branch = event.currentTarget.closest(".shell-nav-branch");
              setDisclosure({ page, open: !open });
              if (!open) requestAnimationFrame(() => branch?.scrollIntoView({ block: "nearest" }));
            }}>
            <NavIcon name="chevron" />
          </button>
        )}
      </div>
      {expandable && (
        <div id={groupId} className="shell-nav-children" role="group" aria-label={item.label} hidden={!open}>
          {open && children.map((child, index) => (
            <Fragment key={child.href}>
              {child.section && child.section !== children[index - 1]?.section &&
                (index > 0 || (depth === 0 && child.section !== "Inventory")) && (
                  <div className="shell-nav-subheading">{child.section}</div>
                )}
              <NavBranch item={child} page={page} depth={depth + 1} />
            </Fragment>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---- Sidebar ----
   One sidebar for the active module. A module with a single
   hub item lists that hub's children; Intune groups its items by section. */

const SECTION_ORDER = ["Workspace", "Manage", "Library", "Get Started", "Tools"];

function moduleSections(nav: NavItem[]): Array<[string, NavItem[]]> {
  const sections = new Map<string, NavItem[]>();
  for (const item of nav) {
    const key = item.section ?? "Workspace";
    sections.set(key, [...(sections.get(key) ?? []), item]);
  }
  const names = [
    ...SECTION_ORDER.filter((name) => sections.has(name)),
    ...[...sections.keys()].filter((name) => !SECTION_ORDER.includes(name)),
  ];
  return names.map((name) => [name, sections.get(name)!]);
}

const RAIL_SETTINGS_ICON =
  "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z";

function RailIcon({ path }: { path: string }) {
  return (
    <svg
      width={18}
      height={18}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={path} />
    </svg>
  );
}

const PANEL_COLLAPSED_KEY = "axis.navPanelCollapsed";

function loadPanelCollapsed(): boolean {
  try {
    return window.localStorage.getItem(PANEL_COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

function savePanelCollapsed(collapsed: boolean): void {
  try {
    window.localStorage.setItem(PANEL_COLLAPSED_KEY, collapsed ? "1" : "0");
  } catch {
    /* ignore quota / private mode */
  }
}

function accountInitials(accountName: string | null): string {
  if (!accountName) return "?";
  const base = accountName.split("@")[0];
  const parts = base.split(/[\s._-]+/).filter(Boolean);
  const letters = parts.length > 1 ? parts[0][0] + parts[1][0] : base.slice(0, 2);
  return letters.toUpperCase();
}

export function AppShell({
  children,
  tenantSwitcher,
  onPortfolio,
  route,
  accountName,
  organizationName,
  mode = "read",
  usesGraphSignIn = false,
  readOnlyScopeExceedsRequest = false,
  exceededWriteScopes = [],
  appVersion,
  autoCheck,
  checkingForUpdate,
  updateStatus,
  onAutoCheckChange,
  onCheckForUpdate,
  onSwapContext,
  contextSwapBusy = false,
  onSignOut,
  clientContainer,
  clientContainerBusy = false,
  onOpenClientContainer,
  onCreateClientContainer,
  onCloseClientContainer,
  onExportClientSnapshot,
  snapshotIssues = [],
  onDismissSnapshotIssues,
  onSnoozeClientStale,
  onCompareClientSnapshots,
}: {
  children: ReactNode;
  tenantSwitcher: ReactNode;
  onPortfolio: () => void;
  route: AppRoute;
  accountName: string | null;
  organizationName: string | null;
  mode?: SessionMode;
  usesGraphSignIn?: boolean;
  readOnlyScopeExceedsRequest?: boolean;
  exceededWriteScopes?: string[];
  appVersion: string | null;
  autoCheck: boolean;
  checkingForUpdate: boolean;
  updateStatus: string | null;
  onAutoCheckChange: (value: boolean) => void;
  onCheckForUpdate: () => void;
  onSwapContext: () => void;
  contextSwapBusy?: boolean;
  onSignOut: () => void;
  clientContainer?: ClientContainerStatus | null;
  clientContainerBusy?: boolean;
  onOpenClientContainer?: () => void;
  onCreateClientContainer?: () => void;
  onCloseClientContainer?: () => void;
  onExportClientSnapshot?: () => void;
  snapshotIssues?: string[];
  onDismissSnapshotIssues?: () => void;
  onSnoozeClientStale?: (days: number) => void;
  onCompareClientSnapshots?: () => void;
}) {
  const { pathname, search } = route;
  const onAppSettings = pathname === APP_SETTINGS_PATH;
  const activeModule = NAV_MODULES.find((module) => module.id === moduleForPath(pathname)) ?? NAV_MODULES[0];
  const hub = activeModule.nav.length === 1 && activeModule.nav[0].children?.length ? activeModule.nav[0] : null;

  const match = onAppSettings ? undefined : matchingNavItems(pathname, search, ALL_NAV)[0];
  // Bare module and inventory routes open the same page as their first child.
  const page = match && (match === hub || match.href === "/intune/devices" || match.href === "/intune/apps")
    ? match.children?.[0]?.href ?? match.href
    : match?.href ?? "";

  // Remember this route for its module and every nav row it sits under (see navMemory).
  const searchText = search.toString();
  useEffect(() => {
    if (onAppSettings) return;
    const keys = [moduleKey(activeModule.id)];
    const walk = (items: NavItem[]) =>
      items.forEach((item) => {
        if (containsPage(item, page)) keys.push(item.href);
        walk(item.children ?? []);
      });
    walk(activeModule.nav);
    rememberRoute(keys, searchText ? `${pathname}?${searchText}` : pathname);
  }, [pathname, searchText, page, onAppSettings, activeModule]);

  useEffect(() => {
    const nav = document.getElementById("client-pages");
    const current = nav?.querySelector("[aria-current=page]");
    const group = current?.closest(".shell-nav-group > .shell-nav-branch");
    const target = group && nav && group.clientHeight <= nav.clientHeight ? group : current;
    target?.scrollIntoView({ block: "nearest" });
  }, [page]);

  const [panelCollapsed, setPanelCollapsedState] = useState(() => loadPanelCollapsed());
  const setPanelCollapsed = (next: boolean | ((current: boolean) => boolean)) => {
    setPanelCollapsedState((current) => {
      const value = typeof next === "function" ? next(current) : next;
      savePanelCollapsed(value);
      return value;
    });
  };

  // "closed" never mounted; "collapsed" keeps the conversation while hidden.
  const [chat, setChat] = useState<"closed" | "open" | "collapsed">("closed");
  const tenantChat = useTenantChat();

  type Menu = "client" | "account" | "modules";
  const [openMenu, setOpenMenu] = useState<Menu | null>(null);
  const moduleMenuRef = useRef<HTMLDivElement | null>(null);
  const clientMenuRef = useRef<HTMLDivElement | null>(null);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);
  const toggleMenu = (menu: Menu) =>
    setOpenMenu((open) => (open === menu ? null : menu));
  const clientName = clientContainer?.manifest?.name ?? null;
  const clientActive = Boolean(clientContainer?.active && clientName);

  useEffect(() => {
    if (!openMenu) return;
    const ref = openMenu === "client" ? clientMenuRef : openMenu === "modules" ? moduleMenuRef : accountMenuRef;
    const onPointer = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpenMenu(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenMenu(null);
    };
    window.addEventListener("mousedown", onPointer);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onPointer);
      window.removeEventListener("keydown", onKey);
    };
  }, [openMenu]);

  const { theme, toggle: toggleTheme } = useTheme();
  const { density, setDensity } = useDensity("compact");

  return (
    <div className="shell">
      <div className="shell-body">
        <aside className={`shell-context${panelCollapsed ? " is-collapsed" : ""}`} aria-label={`${activeModule.label} navigation`}>
          <div className="shell-context-head">
            <strong className="shell-wordmark">Axis</strong>
            <button
              type="button"
              className="axis-btn axis-btn-ghost shell-back-portfolio"
              aria-label="Back to Portfolio"
              title="Back to Portfolio"
              onClick={onPortfolio}
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                <path d="M14 8H2M7 3L2 8l5 5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span>Portfolio</span>
            </button>
            <button
              type="button"
              className="axis-btn axis-btn-ghost axis-btn-icon shell-sidebar-toggle"
              aria-label={panelCollapsed ? "Expand navigation" : "Collapse navigation"}
              aria-expanded={!panelCollapsed} aria-controls="client-pages"
              title={panelCollapsed ? "Expand navigation" : "Collapse navigation"}
              onClick={() => setPanelCollapsed((collapsed) => !collapsed)}
            >
              <svg width={16} height={16} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                <path d="M2.5 4h11M2.5 8h11M2.5 12h11" />
              </svg>
            </button>
          </div>
          <div className="shell-client-context">
            {tenantSwitcher}
            <div className="shell-client" ref={clientMenuRef}>
              <button
                type="button"
                className={`shell-client-switch${clientActive ? " is-active" : ""}${
                  clientContainer?.tenantMismatch ? " is-mismatch" : ""
                }`}
                disabled={clientContainerBusy}
                aria-label={clientActive ? `Client folder · ${clientName}` : "Open or create a client folder"}
                aria-haspopup="menu"
                aria-expanded={openMenu === "client"}
                title={
                  clientActive
                    ? `${clientName}${clientContainer?.root ? `\n${clientContainer.root}` : ""}`
                    : "Open or create a client container"
                }
                onClick={() => toggleMenu("client")}
              >
                <span className="shell-client-dot" aria-hidden="true" />
                <span className="shell-client-label">{clientActive ? clientName : "No client folder"}</span>
                <span className="shell-client-chevron" aria-hidden="true">
                  ▾
                </span>
              </button>
              {openMenu === "client" ? (
                <div className="shell-client-menu" role="menu">
                  <button
                    type="button"
                    role="menuitem"
                    disabled={clientContainerBusy}
                    onClick={() => {
                      setOpenMenu(null);
                      onOpenClientContainer?.();
                    }}
                  >
                    Open container…
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={clientContainerBusy}
                    onClick={() => {
                      setOpenMenu(null);
                      onCreateClientContainer?.();
                    }}
                  >
                    Create container…
                  </button>
                  {clientActive ? (
                    <>
                      <button
                        type="button"
                        role="menuitem"
                        disabled={clientContainerBusy || clientContainer?.tenantMismatch}
                        title={
                          clientContainer?.tenantMismatch
                            ? "Signed-in tenant does not match this container"
                            : undefined
                        }
                        onClick={() => {
                          setOpenMenu(null);
                          onExportClientSnapshot?.();
                        }}
                      >
                        Export snapshot
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setOpenMenu(null);
                          onCompareClientSnapshots?.();
                        }}
                      >
                        Compare & restore…
                      </button>
                      {clientContainer?.root ? (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setOpenMenu(null);
                            void openExternalUrl(clientContainer.root!);
                          }}
                        >
                          Open folder
                        </button>
                      ) : null}
                      <button
                        type="button"
                        role="menuitem"
                        disabled={clientContainerBusy}
                        onClick={() => {
                          setOpenMenu(null);
                          onCloseClientContainer?.();
                        }}
                      >
                        Close container
                      </button>
                    </>
                  ) : null}
                </div>
              ) : null}
            </div>
            <GlobalSearch />
            <div className="shell-module-picker" ref={moduleMenuRef}>
              <button type="button" className="shell-module-trigger" aria-expanded={openMenu === "modules"}
                aria-label={`Switch module · ${activeModule.label}`} title={`Switch module · ${activeModule.label}`}
                onClick={() => toggleMenu("modules")}>
                <NavIcon name={activeModule.nav[0].icon ?? "overview"} />
                <span>{activeModule.label}</span>
                <NavIcon name="chevron" className="shell-module-chevron" />
              </button>
              {openMenu === "modules" ? (
                <nav className="shell-modules" aria-label="Modules">
                  {NAV_MODULES.map((module) => {
                    const isCurrent = !onAppSettings && module.id === activeModule.id;
                    return (
                      <button
                        key={module.id}
                        type="button"
                        className={`shell-module${isCurrent ? " is-active" : ""}`}
                        aria-current={isCurrent ? "page" : undefined}
                        onClick={() => {
                          setOpenMenu(null);
                          navigate(isCurrent ? module.nav[0].href : recallRoute(moduleKey(module.id), module.nav[0].href));
                        }}
                      >
                        {module.label}
                      </button>
                    );
                  })}
                </nav>
              ) : null}
            </div>
          </div>
          <nav className="shell-rail-nav" id="client-pages" aria-label="Workspace pages">
            {moduleSections(hub?.children ?? activeModule.nav).map(([section, items]) => (
              <div key={section} className="shell-nav-group">
                {section !== "Workspace" && section !== "Overview" && <h2 className="shell-nav-section">{section}</h2>}
                {items.map((item) => (
                  <NavBranch key={item.href} item={item} page={page}
                    expandRail={panelCollapsed ? () => setPanelCollapsed(false) : undefined} />
                ))}
              </div>
            ))}
          </nav>
          <footer className="shell-client-footer">
            <button
              type="button"
              title="Settings" aria-label="Settings"
              className={`shell-nav-item shell-nav-settings${onAppSettings ? " active" : ""}`}
              aria-current={onAppSettings ? "page" : undefined}
              onClick={() => navigate(APP_SETTINGS_PATH)}
            >
              <RailIcon path={RAIL_SETTINGS_ICON} />
              <span className="shell-nav-label">Settings</span>
            </button>
            <div className="shell-client-status">
              <span
                className={`shell-session-badge ${mode !== "admin" ? "is-readonly" : "is-admin"}`}
                title={mode !== "admin" ? "Write actions are disabled" : "Write actions are enabled"}
              >
                <span>{mode === "discovery" ? "Discovery" : mode === "read" ? "Read-only" : "Read & Write"}</span>
                <abbr title={mode === "discovery" ? "Discovery" : mode === "read" ? "Read-only" : "Read & Write"}>
                  {mode === "discovery" ? "Disc" : mode === "read" ? "RO" : "RW"}
                </abbr>
              </span>
              <ThrottleIndicator />
              <TaskTracker />
            </div>
            <div className="shell-client-tools">
              {tenantChat ? (
                <button
                  type="button"
                  className={`axis-btn axis-btn-ghost axis-btn-icon${chat === "open" ? " is-on" : ""}`}
                  aria-pressed={chat === "open"}
                  aria-label="Tenant chat"
                  title="Tenant chat"
                  onClick={() => setChat(chat === "open" ? "collapsed" : "open")}
                >
                  <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />
                  </svg>
                </button>
              ) : null}
              <div className="shell-view-toggles" role="group" aria-label="View">
                <button
                  type="button"
                  className={`axis-btn axis-btn-ghost axis-btn-icon${density === "compact" ? " is-on" : ""}`}
                  aria-pressed={density === "compact"}
                  aria-label="Compact view"
                  title={density === "compact" ? "Compact view on" : "Compact view off"}
                  onClick={() => setDensity(density === "compact" ? "comfortable" : "compact")}
                >
                  <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                    {density === "compact" ? (
                      <path d="M4 5h16M4 9h16M4 13h16M4 17h16" />
                    ) : (
                      <path d="M4 6h16M4 12h16M4 18h16" />
                    )}
                  </svg>
                </button>
                <button
                  type="button"
                  className="axis-btn axis-btn-ghost axis-btn-icon"
                  aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
                  title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
                  onClick={toggleTheme}
                >
                  <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    {theme === "dark" ? (
                      <path d="M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
                    ) : (
                      <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
                    )}
                  </svg>
                </button>
              </div>
              <div className="shell-account" ref={accountMenuRef}>
                <button
                  type="button"
                  className="shell-account-button"
                  aria-haspopup="menu"
                  aria-expanded={openMenu === "account"}
                  aria-label="Account"
                  title={[organizationName, accountName].filter(Boolean).join("\n") || "Account"}
                  onClick={() => toggleMenu("account")}
                >
                  {accountInitials(accountName)}
                </button>
                {openMenu === "account" ? (
                  <div className="shell-client-menu shell-account-menu" role="menu">
                    <div className="shell-account-who">
                      <span className="shell-session-org">{organizationName ?? "Signed in"}</span>
                      <span className="shell-session-user">{accountName ?? ""}</span>
                    </div>
                    <button
                      type="button"
                      role="menuitem"
                      disabled={contextSwapBusy}
                      title={
                        usesGraphSignIn
                          ? mode !== "admin"
                            ? "Sign in again for Read & Write permissions"
                            : "Sign in again for read-only permissions"
                          : mode !== "admin"
                            ? "Switch to the saved Read & Write app for this tenant"
                            : "Switch to the saved read-only app for this tenant"
                      }
                      onClick={() => {
                        setOpenMenu(null);
                        onSwapContext();
                      }}
                    >
                      {mode !== "admin" ? "Switch to Read & Write" : "Switch to read-only"}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setOpenMenu(null);
                        navigate(APP_SETTINGS_PATH);
                      }}
                    >
                      Settings
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setOpenMenu(null);
                        onSignOut();
                      }}
                    >
                      Sign out
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          </footer>
        </aside>
      <div className="shell-workspace">
        {mode === "read" && readOnlyScopeExceedsRequest ? (
          <ScopeBanner
            variant="warning"
            dismissKey={SHELL_BANNER_DISMISS_KEYS.scopeWarning}
          >
            <strong>Tenant scopes exceed requested read-only permissions.</strong> Axis requested
            only read permissions, but your Entra tenant has pre-consented write scopes for
            Microsoft Graph Command Line Tools
            {exceededWriteScopes.length ? <> ({exceededWriteScopes.join(", ")})</> : null}. The UI
            stays locked down so no write actions can run.
          </ScopeBanner>
        ) : mode === "discovery" ? (
          <ScopeBanner variant="info" dismissKey={SHELL_BANNER_DISMISS_KEYS.readonlyInfo}>
            <strong>Discovery mode.</strong> Usage reports are included. Write actions and device recovery are disabled.
          </ScopeBanner>
        ) : mode === "read" ? (
          <ScopeBanner variant="info" dismissKey={SHELL_BANNER_DISMISS_KEYS.readonlyInfo}>
            <strong>Read-only mode.</strong> Creating, modifying, deleting, and device management
            actions are disabled for this session.
          </ScopeBanner>
        ) : null}
        {snapshotIssues.length > 0 ? (
          <div className="shell-scope-banner is-warning" role="alert">
            <details className="shell-scope-banner-text">
              <summary>Snapshot export reported {snapshotIssues.length} issue(s). Review before restoring.</summary>
              <ul style={{ maxHeight: "12rem", overflow: "auto" }}>
                {snapshotIssues.map((message, index) => <li key={index}>{message}</li>)}
              </ul>
            </details>
            <button type="button" className="axis-btn axis-btn-ghost" onClick={onDismissSnapshotIssues}>
              Dismiss
            </button>
          </div>
        ) : null}
        {clientContainer?.tenantMismatch ? (
          <div className="shell-scope-banner is-warning" role="alert">
            <div className="shell-scope-banner-icon" aria-hidden="true">
              <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                <line x1="12" y1="9" x2="12" y2="13" />
                <line x1="12" y1="17" x2="12.01" y2="17" />
              </svg>
            </div>
            <div className="shell-scope-banner-text">
              <strong>Tenant mismatch.</strong> Client container{" "}
              <em>{clientContainer.manifest?.name}</em> is bound to a different Entra tenant than
              this session. Snapshot export is blocked until you swap sign-in or open another
              container.
            </div>
          </div>
        ) : null}
        {clientContainer?.stalePrompt && !clientContainer.tenantMismatch ? (
          <div className="shell-scope-banner is-info" role="status">
            <div className="shell-scope-banner-icon" aria-hidden="true">
              <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="16" x2="12" y2="12" />
                <line x1="12" y1="8" x2="12.01" y2="8" />
              </svg>
            </div>
            <div className="shell-scope-banner-text">
              <strong>Snapshot reminder.</strong>{" "}
              {clientContainer.staleReason ??
                `Export a tenant pack and environment as-built for ${clientContainer.manifest?.name ?? "this client"}.`}
            </div>
            <div className="shell-stale-actions">
              <button
                type="button"
                className="axis-btn axis-btn-primary"
                disabled={clientContainerBusy}
                onClick={() => onExportClientSnapshot?.()}
              >
                {clientContainerBusy ? "Working…" : "Export now"}
              </button>
              <SnoozeControl
                busy={clientContainerBusy}
                defaultDays={
                  clientContainer.manifest?.stalePrompt?.snoozeDays ??
                  clientContainer.staleAfterDays ??
                  14
                }
                onSnooze={(days) => onSnoozeClientStale?.(days)}
              />
            </div>
          </div>
        ) : null}
        <main className="shell-main axis-enter">
          {onAppSettings ? (
            <AppSettingsView
              theme={theme}
              onToggleTheme={toggleTheme}
              density={density}
              onDensityChange={setDensity}
              appVersion={appVersion}
              autoCheck={autoCheck}
              checkingForUpdate={checkingForUpdate}
              updateStatus={updateStatus}
              onAutoCheckChange={onAutoCheckChange}
              onCheckForUpdate={onCheckForUpdate}
              onViewActivity={() => navigate("/intune/activity")}
            />
          ) : (
            children
          )}
        </main>
      </div>
        {chat === "closed" || !tenantChat ? null : (
          <aside className="shell-chat" hidden={chat === "collapsed"}>
            <ChatPanel
              onCollapse={() => setChat("collapsed")}
              onPopout={() => {
                setChat("closed");
                void popOutObject("chat", "tenant", "Axis tenant chat");
              }}
            />
          </aside>
        )}
      </div>
    </div>
  );
}
