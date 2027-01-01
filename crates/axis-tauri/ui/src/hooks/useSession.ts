import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  BrowserSignIn,
  GlanceResponse,
  SessionMode,
  StoredSignIn,
  TenantGlance,
} from "../types/glance";
import {
  browserLoginCancel,
  browserLoginStart,
  browserLoginWait,
  deviceSessionStatus,
  fetchGlance,
  listStoredSignIns,
  rememberTenantName,
  refreshGlance,
  signOut,
  useStoredSignIn,
} from "../lib/tauri";
import {
  loadLastExtraScopes,
  saveLastExtraScopes,
  loadLastSessionMode,
  saveLastClientId,
  saveLastSessionMode,
  saveLastSignInApp,
} from "../lib/loginPrefs";
import { clearShellBannerDismissals } from "../lib/readOnly";
import { clearNavMemory } from "../lib/navMemory";
import { clearInventoryCache } from "./useInventory";
import { clearSettingUsage } from "./useSettingUsage";
import { currentSessionGeneration, invalidateSessionReads } from "./useSessionRequest";
import { clearInspectorCache } from "../lib/inspectorCache";
import { clearTasks } from "../lib/tasks";
import { cancelPendingLeave, discardUnsavedInspectorChanges } from "../lib/inspectorDrafts";
import { clearClientCompareCache } from "../lib/clientCompareCache";
import { closeThisWindow, isPopoutRoute } from "../lib/popout";
import { parseHash, PORTFOLIO_TENANTS } from "../lib/route";

function currentIsPopout() {
  return typeof window !== "undefined" && isPopoutRoute(parseHash().pathname);
}

const GRAPH_COMMAND_LINE_CLIENT_ID = "14d82eec-204b-4c2f-b7e8-296a70dab67e";

function isGraphSignIn(clientId: string | null | undefined): boolean {
  const value = clientId?.trim();
  return !value || value.toLowerCase() === GRAPH_COMMAND_LINE_CLIENT_ID;
}

function sameId(left: string | null | undefined, right: string | null | undefined): boolean {
  const a = left?.trim().toLowerCase();
  const b = right?.trim().toLowerCase();
  return Boolean(a && b && a === b);
}

export function useSession() {
  const [signedIn, setSignedIn] = useState(false);
  const [restoring, setRestoring] = useState(true);
  const [accountName, setAccountName] = useState<string | null>(null);
  const [mode, setMode] = useState<SessionMode>(() => loadLastSessionMode());
  const [clientId, setClientId] = useState<string | null>(null);
  const [readOnlyScopeExceedsRequest, setReadOnlyScopeExceedsRequest] = useState(false);
  const [exceededWriteScopes, setExceededWriteScopes] = useState<string[]>([]);
  const [browserSignIn, setBrowserSignIn] = useState<BrowserSignIn | null>(null);
  const [contextSwapTarget, setContextSwapTarget] = useState<SessionMode | null>(null);
  const [missingContextTarget, setMissingContextTarget] = useState<SessionMode | null>(null);
  const [contextError, setContextError] = useState("");
  const [glance, setGlance] = useState<TenantGlance | null>(null);
  const [glanceTenantId, setGlanceTenantId] = useState<string | null>(null);
  const [glanceLoading, setGlanceLoading] = useState(false);
  const [glanceError, setGlanceError] = useState<string | null>(null);
  const loginGeneration = useRef(0);
  const glanceRequest = useRef(0);
  const [sessionGeneration, setSessionGeneration] = useState(currentSessionGeneration);
  const [switching, setSwitching] = useState(false);
  const channel = useRef<BroadcastChannel | null>(null);

  const resetSessionReads = useCallback(() => {
    setSessionGeneration(invalidateSessionReads());
    clearTasks();
    glanceRequest.current++;
    clearInventoryCache();
    clearInspectorCache();
    clearClientCompareCache();
    clearSettingUsage();
    discardUnsavedInspectorChanges();
    cancelPendingLeave();
    setGlance(null);
    setGlanceTenantId(null);
    setGlanceError(null);
    setContextError("");
    setGlanceLoading(false);
  }, []);

  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const events = new BroadcastChannel("axis-session");
    channel.current = events;
    if (currentIsPopout()) {
      events.onmessage = () => {
        loginGeneration.current++;
        resetSessionReads();
        setRestoring(false);
        setSignedIn(false);
        void closeThisWindow().catch(() => undefined);
      };
    }
    return () => {
      events.close();
      channel.current = null;
    };
  }, [resetSessionReads]);

  const loadGlance = useCallback(async (refresh = false): Promise<GlanceResponse | null> => {
    const request = ++glanceRequest.current;
    setGlanceLoading(true);
    try {
      const response = await (refresh ? refreshGlance() : fetchGlance());
      if (request !== glanceRequest.current) return null;
      setGlance(response.glance);
      if (response.tenantId) setGlanceTenantId(response.tenantId.trim().toLowerCase());
      setGlanceError(response.error);
      return response;
    } catch (error) {
      if (request === glanceRequest.current) {
        setGlanceError(error instanceof Error ? error.message : "Failed to load tenant data");
      }
      return null;
    } finally {
      if (request === glanceRequest.current) setGlanceLoading(false);
    }
  }, []);

  const finishSignIn = useCallback(
    async (accountName: string | null, signedInMode?: SessionMode) => {
      const generation = loginGeneration.current;
      resetSessionReads();
      channel.current?.postMessage("changed");
      setBrowserSignIn(null);
      setContextSwapTarget(null);
      setSwitching(false);
      setSignedIn(true);
      setAccountName(accountName);
      setReadOnlyScopeExceedsRequest(false);
      setExceededWriteScopes([]);
      setClientId(null);
      if (signedInMode) {
        setMode(signedInMode);
      }
      let tenantId: string | null = null;
      try {
        const status = await deviceSessionStatus();
        if (generation !== loginGeneration.current) return;
        setMode(status.mode);
        setReadOnlyScopeExceedsRequest(Boolean(status.readOnlyScopeExceedsRequest));
        setExceededWriteScopes(status.exceededWriteScopes ?? []);
        setClientId(status.clientId ?? null);
        tenantId = status.tenantId ?? null;
        setGlanceTenantId(tenantId?.trim().toLowerCase() || null);
        if (status.mode === "admin") {
          clearShellBannerDismissals();
        }
      } catch {
        /* browser-only preview */
      }
      if (generation !== loginGeneration.current) return;
      const response = await loadGlance();
      const tenantName = response?.glance.organizationName?.trim();
      if (generation === loginGeneration.current && tenantId && tenantName) {
        await rememberTenantName(tenantId, tenantName).catch(() => undefined);
      }
    },
    [loadGlance, resetSessionReads],
  );

  const reloadGlance = useCallback(async () => {
    if (sessionGeneration === currentSessionGeneration() && signedIn && !switching) {
      await loadGlance(true);
    }
  }, [loadGlance, sessionGeneration, signedIn, switching]);

  useEffect(() => {
    const generation = ++loginGeneration.current;
    void (async () => {
      try {
        const status = await deviceSessionStatus();
        if (generation !== loginGeneration.current) return;
        setSignedIn(status.signedIn);
        setAccountName(status.accountName);
        if (status.mode) {
          setMode(status.mode);
        }
        setReadOnlyScopeExceedsRequest(Boolean(status.readOnlyScopeExceedsRequest));
        setExceededWriteScopes(status.exceededWriteScopes ?? []);
        setClientId(status.clientId ?? null);
        if (status.signedIn && !currentIsPopout()) {
          setGlanceTenantId(status.tenantId?.trim().toLowerCase() || null);
          // Full-fleet aggregation can take several pages. Let the workspace
          // open once the session is known and show its normal loading state.
          setRestoring(false);
          const response = await loadGlance();
          const tenantName = response?.glance.organizationName?.trim();
          if (generation === loginGeneration.current && status.tenantId && tenantName) {
            await rememberTenantName(status.tenantId, tenantName).catch(() => undefined);
          }
        }
      } catch {
        /* browser-only preview */
      } finally {
        if (generation === loginGeneration.current) setRestoring(false);
      }
    })();
    return () => { loginGeneration.current++; glanceRequest.current++; };
  }, [loadGlance]);

  const cancelLogin = useCallback(async () => {
    const generation = ++loginGeneration.current;
    const flowId = browserSignIn?.flowId;
    setBrowserSignIn(null);
    setContextSwapTarget(null);
    if (flowId) {
      await browserLoginCancel(flowId).catch(() => undefined);
    }
    if (generation === loginGeneration.current && signedIn) {
      setSwitching(false);
      void loadGlance();
    }
  }, [browserSignIn, signedIn, loadGlance]);

  const switchBrowserContext = useCallback(
    async (targetMode: SessionMode, appId: string | null, extras = loadLastExtraScopes()) => {
      const generation = ++loginGeneration.current;
      setContextSwapTarget(targetMode);
      resetSessionReads();
      setSwitching(true);
      let start: BrowserSignIn | undefined;
      try {
        start = await browserLoginStart(targetMode, extras, appId);
        if (generation !== loginGeneration.current) {
          await browserLoginCancel(start.flowId).catch(() => undefined);
          return;
        }
        setBrowserSignIn(start);
        const result = await browserLoginWait(start.flowId);
        if (generation !== loginGeneration.current) return;
        if (result.status === "signedIn") {
          saveLastSessionMode(result.mode ?? targetMode);
          saveLastExtraScopes(extras);
          await finishSignIn(result.accountName ?? null, result.mode);
          return;
        }
        if (result.status === "failed") {
          throw new Error(result.error);
        }
        throw new Error("Sign-in did not finish. Try again.");
      } catch (err) {
        if (generation === loginGeneration.current) {
          void loadGlance();
        }
        throw err;
      } finally {
        if (generation === loginGeneration.current) {
          setSwitching(false);
          setBrowserSignIn(null);
          setContextSwapTarget(null);
          if (start) await browserLoginCancel(start.flowId).catch(() => undefined);
        }
      }
    },
    [finishSignIn, loadGlance, resetSessionReads],
  );

  const showConnection = useCallback(
    async (client: StoredSignIn, destination: "workspace" | "portfolio", workspacePath = "/intune") => {
      loginGeneration.current++;
      saveLastSessionMode(client.mode);
      saveLastExtraScopes(client.extraScopes.join(" "));
      saveLastSignInApp(client.graphCommandLine ? "graph" : "registration");
      saveLastClientId(client.graphCommandLine ? "" : client.clientId);
      clearShellBannerDismissals();
      clearNavMemory();
      window.location.hash = destination === "workspace" ? workspacePath : PORTFOLIO_TENANTS;
      await finishSignIn(client.accountName ?? null, client.mode);
    },
    [finishSignIn],
  );

  const useStored = useCallback(
    async (client: StoredSignIn, workspacePath?: string) => {
      const generation = ++loginGeneration.current;
      const outcome = await useStoredSignIn(client.clientId, client.tenantId);
      if (generation !== loginGeneration.current) return;
      if (outcome.status === "needsBrowser") return outcome;
      await showConnection({ ...client, mode: outcome.mode, accountName: outcome.accountName }, "workspace", workspacePath);
    },
    [showConnection],
  );

  const logout = useCallback(async () => {
    const generation = ++loginGeneration.current;
    clearNavMemory();
    resetSessionReads();
    channel.current?.postMessage("signed-out");
    setRestoring(true);
    setSwitching(false);
    setBrowserSignIn(null);
    setContextSwapTarget(null);
    setMissingContextTarget(null);
    setSignedIn(false);
    setAccountName(null);
    setReadOnlyScopeExceedsRequest(false);
    setExceededWriteScopes([]);
    setClientId(null);
    try {
      await signOut();
    } finally {
      if (generation === loginGeneration.current) setRestoring(false);
    }
  }, [resetSessionReads]);

  const changeAccess = useCallback(async () => {
    const generation = ++loginGeneration.current;
    const targetMode: SessionMode = mode === "admin" ? "read" : "admin";
    let currentClient = clientId;
    let tenantId = glanceTenantId;
    try {
      const status = await deviceSessionStatus();
      currentClient = status.clientId ?? currentClient;
      tenantId = status.tenantId ?? tenantId;
    } catch {
      /* use the client id already on the session */
    }
    if (generation !== loginGeneration.current) return;
    if (!tenantId) throw new Error("Refresh the current tenant before changing access, or sign in from Portfolio → Tenants.");
    setGlanceTenantId(tenantId.toLowerCase());
    if (isGraphSignIn(currentClient)) {
      await switchBrowserContext(targetMode, currentClient);
      return;
    }
    const saved = await listStoredSignIns();
    if (generation !== loginGeneration.current) return;
    const match = saved.find(
      (entry) =>
        !entry.graphCommandLine &&
        entry.mode === targetMode &&
        sameId(entry.tenantId, tenantId) &&
        !sameId(entry.clientId, currentClient),
    );
    if (!match) {
      setMissingContextTarget(targetMode);
      return;
    }
    resetSessionReads();
    setSwitching(true);
    try {
      const outcome = await useStoredSignIn(match.clientId, tenantId);
      if (generation !== loginGeneration.current) return;
      if (outcome.status === "signedIn") {
        await finishSignIn(outcome.accountName ?? null, outcome.mode);
        return;
      }
      await switchBrowserContext(outcome.mode, outcome.clientId, outcome.extraScopes.join(" "));
    } catch (err) {
      if (generation === loginGeneration.current) {
        setSwitching(false);
        void loadGlance();
      }
      throw err;
    }
  }, [clientId, glanceTenantId, finishSignIn, switchBrowserContext, mode, resetSessionReads, loadGlance]);

  const swapContext = useCallback(async () => {
    setContextError("");
    try {
      await changeAccess();
    } catch (error) {
      setContextError(error instanceof Error ? error.message : String(error));
    }
  }, [changeAccess]);

  const dismissMissingContext = useCallback(() => {
    setMissingContextTarget(null);
    setContextError("");
  }, []);

  const contextSwapActive = signedIn && browserSignIn != null && contextSwapTarget != null;

  return useMemo(
    () => ({
      sessionGeneration,
      switching,
      signedIn,
      restoring,
      accountName,
      mode,
      clientId,
      usesGraphSignIn: isGraphSignIn(clientId),
      isReadOnly: mode !== "admin",
      readOnlyScopeExceedsRequest,
      exceededWriteScopes,
      browserSignIn,
      contextSwapActive,
      contextSwapTargetMode: contextSwapTarget,
      contextError,
      missingContextTarget,
      dismissMissingContext,
      glance,
      glanceTenantId,
      glanceLoading,
      glanceError,
      useStored,
      showConnection,
      logout,
      cancelLogin,
      swapContext,
      reloadGlance,
    }),
    [
      accountName,
      cancelLogin,
      contextSwapActive,
      contextSwapTarget,
      contextError,
      dismissMissingContext,
      missingContextTarget,
      browserSignIn,
      exceededWriteScopes,
      glance,
      glanceTenantId,
      glanceError,
      glanceLoading,
      logout,
      clientId,
      mode,
      readOnlyScopeExceedsRequest,
      reloadGlance,
      restoring,
      sessionGeneration,
      switching,
      signedIn,
      swapContext,
      showConnection,
      useStored,
    ],
  );
}
