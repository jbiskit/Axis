import { useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isTauri } from "./lib/tauri";
import { AppShell } from "./components/AppShell";
import { ClientReports } from "./components/ReportLibrary";
import { TenantDashboard, usePortfolioScope } from "./components/TenantDashboard";
import { AppSettingsView } from "./components/AppSettingsView";
import { useDensity, useTheme } from "./lib/theme";
import { useTenantRegistry } from "./hooks/useTenantRegistry";
import { ContextSwapDialog, MissingContextDialog } from "./components/ContextSwapDialog";
import { CreateClientContainerDialog } from "./components/CreateClientContainerDialog";
import { IntuneWorkspace } from "./components/IntuneWorkspace";
import { EntraWorkspace } from "./components/modules/EntraWorkspace";
import { PurviewWorkspace } from "./components/modules/PurviewWorkspace";
import { DefenderWorkspace } from "./components/modules/DefenderWorkspace";
import { moduleForPath } from "./lib/nav";
import type { ConnectionRequest } from "./components/TenantConnections";
import { TenantSwitcher } from "./components/TenantSwitcher";
import { PopoutView } from "./components/PopoutView";
import { UnsavedLeaveGuard } from "./components/workbench/UnsavedLeaveGuard";
import { UpdateDialog } from "./components/UpdateDialog";
import { useClientContainer } from "./hooks/useClientContainer";
import { useHashRoute } from "./hooks/useHashRoute";
import { useSession } from "./hooks/useSession";
import { useUpdater } from "./hooks/useUpdater";
import { requestLeave } from "./lib/inspectorDrafts";
import { navigate, PORTFOLIO_PATH, PORTFOLIO_SETTINGS, PORTFOLIO_TENANTS } from "./lib/route";
import { isPopoutRoute } from "./lib/popout";
import { AI_SETTINGS_EVENT, openAiSettings } from "./lib/tenantChat";
import { clearShellBannerDismissals, ReadOnlyProvider } from "./lib/readOnly";

export default function App() {
  const session = useSession();
  const route = useHashRoute();
  const isPopout = isPopoutRoute(route.pathname);
  useEffect(() => {
    if (isPopout || !isTauri()) return;
    const main = getCurrentWindow();
    const unlisten = main.listen(AI_SETTINGS_EVENT, async () => {
      openAiSettings();
      await main.unminimize();
      await main.setFocus();
    });
    return () => { void unlisten.then(stop => stop()); };
  }, [isPopout]);
  const registry = useTenantRegistry(isPopout ? null : session.glanceTenantId, session.glance, session.glanceError);
  const updater = useUpdater(!isPopout);
  const scope = usePortfolioScope();
  const portfolioHref = useRef(PORTFOLIO_PATH);
  useEffect(() => {
    if (route.pathname === PORTFOLIO_PATH) portfolioHref.current = route.href;
  }, [route.pathname, route.href]);

  const updateDialog = (
    <UpdateDialog
      phase={updater.phase}
      update={updater.update}
      progress={updater.progress}
      error={updater.error}
      busy={updater.busy}
      onLater={updater.dismiss}
      onDownload={() => void updater.startDownload()}
      onRelaunch={() => void updater.relaunch()}
    />
  );

  if (isPopout) {
    return (
      <div className="popout-shell">
        <header className="popout-titlebar">
          <span className="shell-mark">AX</span>
          <h1>Inspector</h1>
        </header>
        <main className="popout-main">
          {session.restoring ? (
            <p className="muted">Loading inspector…</p>
          ) : !session.signedIn ? (
            <p className="muted">No live session in this window. Sign in from the main Axis window, then pop out again.</p>
          ) : (
            <ReadOnlyProvider value={session.isReadOnly} discovery={session.mode === "discovery"}>
              <PopoutView kind={route.search.get("kind") ?? ""} id={route.search.get("id") ?? ""} />
            </ReadOnlyProvider>
          )}
        </main>
        <UnsavedLeaveGuard />
      </div>
    );
  }

  if (session.restoring) {
    return (
      <div className="login-screen">
        <div className="login-restore">
          <span className="shell-mark">AX</span>
          <p style={{ margin: 0 }}>Checking Windows Credential Manager for a saved Axis session…</p>
        </div>
        {updateDialog}
      </div>
    );
  }

  if (session.switching) {
    return session.contextSwapTargetMode && session.browserSignIn ? (
      <ContextSwapDialog targetMode={session.contextSwapTargetMode} url={session.browserSignIn.authorizeUrl}
        onCancel={() => void session.cancelLogin()} />
    ) : (
      <div className="login-screen">Switching sessions…</div>
    );
  }

  return (
    <>
      <DesktopWorkspace key={session.sessionGeneration} session={session} route={route} updater={updater}
        registry={registry} scope={scope} onPortfolio={() => navigate(portfolioHref.current)} />
      <UnsavedLeaveGuard />
      {updateDialog}
    </>
  );
}

function DashboardPreferences({ updater }: { updater: ReturnType<typeof useUpdater> }) {
  const { theme, toggle } = useTheme();
  const { density, setDensity } = useDensity();
  return <AppSettingsView theme={theme} onToggleTheme={toggle} density={density} onDensityChange={setDensity}
    appVersion={updater.appVersion} autoCheck={updater.autoCheck} checkingForUpdate={updater.checking}
    updateStatus={updater.status} onAutoCheckChange={updater.setAutoCheck} onCheckForUpdate={() => void updater.checkNow()} />;
}

function DesktopWorkspace({ session, route, updater, registry, scope, onPortfolio }: {
  scope: ReturnType<typeof usePortfolioScope>;
  onPortfolio: () => void;
  registry: ReturnType<typeof useTenantRegistry>;
  session: ReturnType<typeof useSession>;
  route: ReturnType<typeof useHashRoute>;
  updater: ReturnType<typeof useUpdater>;
}) {
  const client = useClientContainer(session.signedIn);
  const [connection, setConnection] = useState<ConnectionRequest | null>(null);
  const settings = route.pathname === PORTFOLIO_SETTINGS || (!session.signedIn && route.pathname === "/intune/app-settings");
  const portfolio = !session.signedIn || route.pathname === PORTFOLIO_PATH || settings;
  const audits = route.pathname === "/" + moduleForPath(route.pathname) + "/audits";
  const tenantHref = useRef("/intune");
  useEffect(() => {
    if (!portfolio && route.pathname !== "/intune/app-settings") tenantHref.current = route.href;
  }, [portfolio, route.pathname, route.href]);

  function connect(next: ConnectionRequest) {
    setConnection(next);
    window.location.hash = PORTFOLIO_TENANTS;
  }
  function onSignOut() {
    requestLeave(() => {
      clearShellBannerDismissals();
      scope.setSearch("");
      scope.setFilter("");
      scope.setSelection([]);
      scope.setScopeIds(null);
      window.location.hash = PORTFOLIO_TENANTS;
      void session.logout();
    });
  }

  const switcher = <TenantSwitcher portfolio={portfolio} session={session} tenants={registry.tenants} onConnect={connect} />;
  if (portfolio) {
    const tenant = session.glance?.organizationName || registry.tenants.find(t => t.id === session.glanceTenantId)?.name;
    return (
      <ReadOnlyProvider value={session.signedIn && session.isReadOnly} discovery={session.signedIn && session.mode === "discovery"}>
        <div className="portfolio-shell">
          <header className="portfolio-topbar">
            <span className="shell-mark" aria-hidden="true">AX</span>
            <strong>Axis</strong>
            <span className="portfolio-title">Portfolio</span>
            <div className="portfolio-actions">
              {session.signedIn && <button className="axis-btn portfolio-resume" title={tenant || session.accountName || "Tenant workspace"}
                onClick={() => navigate(tenantHref.current)}>
                <span>Resume {tenant || "tenant workspace"}</span> ↗
              </button>}
              {switcher}
              <button className="axis-btn" onClick={settings ? onPortfolio : () => navigate(PORTFOLIO_SETTINGS)}>
                {settings ? "Back to Portfolio" : "Axis settings"}
              </button>
              {session.signedIn && <button className="axis-btn" onClick={onSignOut}>Sign out</button>}
            </div>
          </header>
          <main className="tenant-home">
            {settings ? <DashboardPreferences updater={updater} /> : (
              <TenantDashboard registry={registry} session={session} scopeState={scope} viewParam={route.search.get("view")}
                clientContainer={client.status} connection={connection} onConnectionStarted={() => setConnection(null)} />
            )}
          </main>
        </div>
      </ReadOnlyProvider>
    );
  }

  return (
    <ReadOnlyProvider value={session.isReadOnly} discovery={session.mode === "discovery"}>
      <AppShell
        onPortfolio={onPortfolio}
        tenantSwitcher={switcher}
        route={route}
        accountName={session.accountName}
        organizationName={session.glance?.organizationName ?? null}
        mode={session.mode}
        usesGraphSignIn={session.usesGraphSignIn}
        readOnlyScopeExceedsRequest={session.readOnlyScopeExceedsRequest}
        exceededWriteScopes={session.exceededWriteScopes}
        appVersion={updater.appVersion}
        autoCheck={updater.autoCheck}
        checkingForUpdate={updater.checking}
        updateStatus={updater.status}
        onAutoCheckChange={updater.setAutoCheck}
        onCheckForUpdate={() => void updater.checkNow()}
        onSwapContext={() => requestLeave(() => void session.swapContext())}
        contextSwapBusy={session.contextSwapActive}
        clientContainer={client.status}
        clientContainerBusy={client.busy}
        onOpenClientContainer={() => void client.open()}
        onCreateClientContainer={() => void client.beginCreate()}
        onCloseClientContainer={() => void client.clear()}
        onExportClientSnapshot={() => void client.exportSnapshot()}
        snapshotIssues={client.snapshotIssues}
        onDismissSnapshotIssues={client.dismissSnapshotIssues}
        onSnoozeClientStale={(days) => void client.snooze(days)}
        onCompareClientSnapshots={() => {
          window.location.hash = "/intune/client";
        }}
        onSignOut={onSignOut}
      >
        {session.contextError && <div className="axis-alert axis-alert-warning" role="alert">
          Could not switch access. {session.contextError}{" "}
          <button className="axis-btn" onClick={session.dismissMissingContext}>Dismiss</button>
        </div>}
        {session.glanceTenantId && <ClientReports key={session.glanceTenantId} tenantId={session.glanceTenantId}
          tenantName={session.glance?.organizationName || session.glanceTenantId}
          path={audits ? route.pathname : null} report={audits ? route.search.get("report") : null}
          viewParam={audits ? route.search.get("view") : null} />}
        {audits ? (
          !session.glanceTenantId && <div role="status">{session.glanceLoading ? "Identifying the active tenant…" : "Reconnect this tenant to run reports."}</div>
        ) : moduleForPath(route.pathname) === "entra" ? (
          <EntraWorkspace route={route} signedIn={session.signedIn} />
        ) : moduleForPath(route.pathname) === "purview" ? (
          <PurviewWorkspace route={route} signedIn={session.signedIn} />
        ) : moduleForPath(route.pathname) === "defender" ? (
          <DefenderWorkspace route={route} signedIn={session.signedIn} />
        ) : (
        <IntuneWorkspace
          route={route}
          glance={session.glance}
          glanceLoading={session.glanceLoading}
          glanceError={session.glanceError}
          accountName={session.accountName}
          signedIn={session.signedIn}
          onRefreshGlance={() => void session.reloadGlance()}
          clientContainer={client.status}
          onRefreshClientContainer={() => void client.refresh()}
        />
        )}
      </AppShell>
      {session.missingContextTarget ? (
        <MissingContextDialog
          targetMode={session.missingContextTarget}
          onAddRegistration={() => requestLeave(() => {
            const id = session.glanceTenantId;
            connect({ tenant: id ? { id, name: session.glance?.organizationName || id } : undefined,
              add: true, mode: session.missingContextTarget ?? undefined });
            session.dismissMissingContext();
          })}
          onClose={session.dismissMissingContext}
        />
      ) : null}
      {client.createPath ? (
        <CreateClientContainerDialog
          folderPath={client.createPath}
          busy={client.busy}
          error={client.error}
          defaultName={session.glance?.organizationName}
          onCancel={client.cancelCreate}
          onCreate={(name, primaryDomain) => void client.finishCreate(name, primaryDomain)}
        />
      ) : null}
    </ReadOnlyProvider>
  );
}
