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
  forgetStoredSignIn,
  listStoredSignIns,
  rememberTenantName,
  openExternalUrl,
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
import { clearInventoryCache } from "./useInventory";
import { clearSettingUsage } from "./useSettingUsage";
import { currentSessionGeneration, invalidateSessionReads } from "./useSessionRequest";
import { clearInspectorCache } from "../lib/inspectorCache";
import { cancelPendingLeave, discardUnsavedInspectorChanges } from "../lib/inspectorDrafts";
import { clearClientCompareCache } from "../lib/clientCompareCache";
import { closeThisWindow, isPopoutRoute } from "../lib/popout";
import { parseHash } from "../lib/route";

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
  const [storedSignIns, setStoredSignIns] = useState<StoredSignIn[]>([]);
  const [contextSwapTarget, setContextSwapTarget] = useState<SessionMode | null>(null);
  const [missingContextTarget, setMissingContextTarget] = useState<SessionMode | null>(null);
  const [glance, setGlance] = useState<TenantGlance | null>(null);
  const [glanceLoading, setGlanceLoading] = useState(false);
  const [glanceError, setGlanceError] = useState<string | null>(null);
  const loginGeneration = useRef(0);
  const glanceRequest = useRef(0);
  const [sessionGeneration, setSessionGeneration] = useState(currentSessionGeneration);
  const [switching, setSwitching] = useState(false);
  const channel = useRef<BroadcastChannel | null>(null);

  const resetSessionReads = useCallback(() => {
    setSessionGeneration(invalidateSessionReads());
    glanceRequest.current++;
    clearInventoryCache();
    clearInspectorCache();
    clearClientCompareCache();
    clearSettingUsage();
    discardUnsavedInspectorChanges();
    cancelPendingLeave();
    setGlance(null);
    setGlanceError(null);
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

  const reloadStoredSignIns = useCallback(async () => {
    try {
      setStoredSignIns(await listStoredSignIns());
    } catch {
      setStoredSignIns([]);
    }
  }, []);

  const loadGlance = useCallback(async (refresh = false): Promise<GlanceResponse | null> => {
    const request = ++glanceRequest.current;
    setGlanceLoading(true);
    try {
      const response = await (refresh ? refreshGlance() : fetchGlance());
      if (request !== glanceRequest.current) return null;
      setGlance(response.glance);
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
          // Full-fleet aggregation can take several pages. Let the workspace
          // open once the session is known and show its normal loading state.
          setRestoring(false);
          const response = await loadGlance();
          const tenantName = response?.glance.organizationName?.trim();
          if (generation === loginGeneration.current && status.tenantId && tenantName) {
            await rememberTenantName(status.tenantId, tenantName).catch(() => undefined);
          }
        } else if (!status.signedIn) {
          await reloadStoredSignIns();
        }
      } catch {
        /* browser-only preview */
      } finally {
        if (generation === loginGeneration.current) setRestoring(false);
      }
    })();
    return () => { loginGeneration.current++; glanceRequest.current++; };
  }, [loadGlance, reloadStoredSignIns]);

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

  const login = useCallback(
    async (
      requestedMode?: SessionMode,
      extraScopes?: string,
      options?: { deferModeUntilSignedIn?: boolean; clientId?: string | null },
    ) => {
      const generation = ++loginGeneration.current;
      const targetMode = requestedMode ?? loadLastSessionMode();
      saveLastSessionMode(targetMode);
      const requestedClientId = options?.clientId?.trim() || null;
      if (!options?.deferModeUntilSignedIn) {
        if (requestedClientId) {
          saveLastSignInApp("registration");
          saveLastClientId(requestedClientId);
        } else {
          saveLastSignInApp("graph");
        }
      }
      if (options?.deferModeUntilSignedIn) {
        setContextSwapTarget(targetMode);
      } else {
        setContextSwapTarget(null);
        setMode(targetMode);
      }

      const extras = extraScopes ?? loadLastExtraScopes();
      if (extraScopes !== undefined) {
        saveLastExtraScopes(extraScopes);
      }
      if (options?.deferModeUntilSignedIn) {
        resetSessionReads();
        setSwitching(true);
      }
      let start: BrowserSignIn | undefined;
      try {
        start = await browserLoginStart(targetMode, extras, requestedClientId);
        if (generation !== loginGeneration.current) {
          await browserLoginCancel(start.flowId).catch(() => undefined);
          return;
        }
        setBrowserSignIn(start);
        await openExternalUrl(start.authorizeUrl);
        if (generation !== loginGeneration.current) return;
        const result = await browserLoginWait(start.flowId);
        if (generation !== loginGeneration.current) return;
        if (result.status === "signedIn") {
          await finishSignIn(result.accountName ?? null, result.mode);
          return;
        }
        if (result.status === "failed") {
          throw new Error(result.error);
        }
        throw new Error("Sign-in did not finish. Try again.");
      } catch (err) {
        if (generation === loginGeneration.current && options?.deferModeUntilSignedIn) {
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

  const useStored = useCallback(
    async (client: StoredSignIn) => {
      const generation = ++loginGeneration.current;
      const outcome = await useStoredSignIn(client.clientId);
      if (generation !== loginGeneration.current) return;
      if (outcome.status === "signedIn") {
        await finishSignIn(outcome.accountName ?? null, outcome.mode);
        return;
      }
      await login(outcome.mode, outcome.extraScopes.join(" "), {
        clientId: client.graphCommandLine ? null : outcome.clientId,
      });
    },
    [finishSignIn, login],
  );

  const forgetStored = useCallback(
    async (clientId: string) => {
      await forgetStoredSignIn(clientId);
      await reloadStoredSignIns();
    },
    [reloadStoredSignIns],
  );

  const logout = useCallback(async () => {
    const generation = ++loginGeneration.current;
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
      if (generation === loginGeneration.current) await reloadStoredSignIns();
    } finally {
      if (generation === loginGeneration.current) setRestoring(false);
    }
  }, [reloadStoredSignIns, resetSessionReads]);

  const swapContext = useCallback(async () => {
    const generation = ++loginGeneration.current;
    const targetMode: SessionMode = mode === "read" ? "admin" : "read";
    let currentClient = clientId;
    let tenantId: string | null = null;
    try {
      const status = await deviceSessionStatus();
      currentClient = status.clientId ?? currentClient;
      tenantId = status.tenantId ?? null;
    } catch {
      /* use the client id already on the session */
    }
    if (generation !== loginGeneration.current) return;
    if (isGraphSignIn(currentClient)) {
      await login(targetMode, undefined, {
        deferModeUntilSignedIn: true,
        clientId: currentClient,
      });
      return;
    }
    if (!tenantId || !currentClient) {
      setMissingContextTarget(targetMode);
      return;
    }
    let saved: StoredSignIn[] = [];
    try {
      saved = await listStoredSignIns();
      if (generation !== loginGeneration.current) return;
      setStoredSignIns(saved);
    } catch {
      if (generation !== loginGeneration.current) return;
      setMissingContextTarget(targetMode);
      return;
    }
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
      const outcome = await useStoredSignIn(match.clientId);
      if (generation !== loginGeneration.current) return;
      if (outcome.status === "signedIn") {
        await finishSignIn(outcome.accountName ?? null, outcome.mode);
        return;
      }
      await login(outcome.mode, outcome.extraScopes.join(" "), {
        deferModeUntilSignedIn: true,
        clientId: outcome.clientId,
      });
    } catch (err) {
      if (generation === loginGeneration.current) {
        setSwitching(false);
        void loadGlance();
      }
      throw err;
    }
  }, [clientId, finishSignIn, login, mode, resetSessionReads, loadGlance]);

  const dismissMissingContext = useCallback(() => {
    setMissingContextTarget(null);
  }, []);

  const signInMissingContextWithGraph = useCallback(async () => {
    const targetMode = missingContextTarget;
    setMissingContextTarget(null);
    if (!targetMode) return;
    await login(targetMode, undefined, {
      deferModeUntilSignedIn: true,
      clientId: null,
    });
  }, [login, missingContextTarget]);

  const signOutToCreateRegistration = useCallback(async () => {
    const targetMode = missingContextTarget ?? "admin";
    setMissingContextTarget(null);
    saveLastSignInApp("registration");
    saveLastSessionMode(targetMode);
    saveLastClientId("");
    await logout();
  }, [logout, missingContextTarget]);

  const contextSwapActive = signedIn && browserSignIn != null && contextSwapTarget != null;

  return useMemo(
    () => ({
      sessionGeneration,
      switching,
      signedIn,
      restoring,
      accountName,
      mode,
      usesGraphSignIn: isGraphSignIn(clientId),
      isReadOnly: mode === "read",
      readOnlyScopeExceedsRequest,
      exceededWriteScopes,
      browserSignIn,
      storedSignIns,
      contextSwapActive,
      contextSwapTargetMode: contextSwapTarget,
      missingContextTarget,
      dismissMissingContext,
      signInMissingContextWithGraph,
      signOutToCreateRegistration,
      glance,
      glanceLoading,
      glanceError,
      login,
      useStored,
      forgetStored,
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
      dismissMissingContext,
      missingContextTarget,
      browserSignIn,
      storedSignIns,
      exceededWriteScopes,
      forgetStored,
      glance,
      glanceError,
      glanceLoading,
      login,
      logout,
      clientId,
      mode,
      readOnlyScopeExceedsRequest,
      reloadGlance,
      restoring,
      sessionGeneration,
      switching,
      signedIn,
      signInMissingContextWithGraph,
      signOutToCreateRegistration,
      swapContext,
      useStored,
    ],
  );
}
