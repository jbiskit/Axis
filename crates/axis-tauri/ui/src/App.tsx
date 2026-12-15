import { AppShell } from "./components/AppShell";
import { ContextSwapDialog, MissingContextDialog } from "./components/ContextSwapDialog";
import { CreateClientContainerDialog } from "./components/CreateClientContainerDialog";
import { IntuneWorkspace } from "./components/IntuneWorkspace";
import { EntraWorkspace } from "./components/modules/EntraWorkspace";
import { PurviewWorkspace } from "./components/modules/PurviewWorkspace";
import { DefenderWorkspace } from "./components/modules/DefenderWorkspace";
import { moduleForPath } from "./lib/nav";
import { LoginScreen } from "./components/LoginScreen";
import { PopoutView } from "./components/PopoutView";
import { UnsavedLeaveGuard } from "./components/workbench/UnsavedLeaveGuard";
import { UpdateDialog } from "./components/UpdateDialog";
import { useClientContainer } from "./hooks/useClientContainer";
import { useHashRoute } from "./hooks/useHashRoute";
import { useSession } from "./hooks/useSession";
import { useUpdater } from "./hooks/useUpdater";
import { requestLeave } from "./lib/inspectorDrafts";
import { isPopoutRoute } from "./lib/popout";
import { clearShellBannerDismissals, ReadOnlyProvider } from "./lib/readOnly";

export default function App() {
  const session = useSession();
  const route = useHashRoute();
  const isPopout = isPopoutRoute(route.pathname);
  const updater = useUpdater(!isPopout);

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
            <ReadOnlyProvider value={session.isReadOnly}>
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

  if (!session.signedIn) {
    return (
      <>
        <LoginScreen
          browserSignIn={session.browserSignIn}
          storedSignIns={session.storedSignIns}
          onLogin={(mode, extraScopes, clientId) =>
            session.login(mode, extraScopes, { clientId })
          }
          onUseStored={(client) => session.useStored(client)}
          onForgetStored={(clientId) => session.forgetStored(clientId)}
          onCancel={() => {
            void session.cancelLogin();
          }}
          appVersion={updater.appVersion}
          autoCheck={updater.autoCheck}
          checkingForUpdate={updater.checking}
          updateStatus={updater.status}
          onAutoCheckChange={updater.setAutoCheck}
          onCheckForUpdate={() => void updater.checkNow()}
        />
        {updateDialog}
      </>
    );
  }

  if (session.switching) {
    return session.contextSwapTargetMode && session.browserSignIn ? (
      <ContextSwapDialog targetMode={session.contextSwapTargetMode} onCancel={() => void session.cancelLogin()} />
    ) : (
      <div className="login-screen">Switching sessions…</div>
    );
  }

  return (
    <>
      <SignedInWorkspace key={session.sessionGeneration} session={session} route={route} updater={updater} />
      {updateDialog}
    </>
  );
}

function SignedInWorkspace({ session, route, updater }: {
  session: ReturnType<typeof useSession>;
  route: ReturnType<typeof useHashRoute>;
  updater: ReturnType<typeof useUpdater>;
}) {
  const client = useClientContainer(session.signedIn);

  return (
    <ReadOnlyProvider value={session.isReadOnly}>
      <AppShell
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
        onSignOut={() => {
          requestLeave(() => {
            clearShellBannerDismissals();
            window.location.hash = "/intune";
            void session.logout();
          });
        }}
      >
        {moduleForPath(route.pathname) === "entra" ? (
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
      <UnsavedLeaveGuard />
      {session.missingContextTarget ? (
        <MissingContextDialog
          targetMode={session.missingContextTarget}
          onSignInWithGraph={() => void session.signInMissingContextWithGraph()}
          onSignOutToCreate={() => {
            requestLeave(() => {
              clearShellBannerDismissals();
              window.location.hash = "/intune";
              void session.signOutToCreateRegistration();
            });
          }}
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
