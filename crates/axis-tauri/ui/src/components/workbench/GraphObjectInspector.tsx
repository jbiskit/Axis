import { useSessionRequest } from "../../hooks/useSessionRequest";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { closeThisWindow, popOutObject } from "../../lib/popout";
import {
  assignmentFilterLabel,
  fromPolicySet,
  graphHasAllDevicesTarget,
  graphHasAllUsersTarget,
  summarizeAssignmentDraft,
} from "../../lib/assignmentSummary";
import { intunePortalUrlForKind } from "../../lib/intune/portalLinks";
import {
  fetchGraphObjectDetail,
  loadAssignmentWorkspace,
  REVIEW_KINDS,
  saveTextFile,
  updateScriptContent,
} from "../../lib/tauri";
import {
  clearCachedObject,
  readCachedAssignmentDrafts,
  readCachedObjectDetail,
  requestObjectRefresh,
  writeCachedAssignmentDrafts,
  writeCachedObjectDetail,
} from "../../lib/inspectorCache";
import { requestLeave, useInspectorDirty } from "../../lib/inspectorDrafts";
import { READ_ONLY_WRITE_HINT, useReadOnly } from "../../lib/readOnly";
import { parseScriptInspectorKind } from "../../lib/scriptKinds";
import type { AssignmentDraft, GraphObjectDetail, MobileAppSummary } from "../../types/inventory";
import type { MobileAppDeleteLink } from "../../lib/tauri";
import { AppDependencyPane } from "./AppDependencyGraph";
import { OpenInIntune } from "../intune/OpenInIntune";
import { ContextMenu, type ContextMenuState } from "../ui/ContextMenu";
import { AutopilotAssignedDevices } from "./AutopilotAssignedDevices";
import { ObjectDeleteButton, ObjectScopeTagsButton } from "./ObjectListMenu";
import { ScriptCodeEditor } from "../ui/ScriptCodeEditor";
import { ScriptRunSettingsFields } from "./ScriptRunSettingsFields";
import { PageHeader, RefreshIcon } from "../ui/PageChrome";
import { platformDisplayName } from "../../lib/platforms";
import { CatalogSettingInstances } from "./CatalogSettingInstances";
import { CompliancePolicyStatus } from "./CompliancePolicyStatus";
import { DeviceConfigurationEditor } from "./DeviceConfigurationEditor";
import { ringType } from "../../lib/deviceConfiguration";
import { DeploymentStatus, hasDeploymentStatus, refreshDeployment } from "./DeploymentStatus";
import { ComplianceSettingsView } from "./ComplianceSettingsView";
import { InspectorSaveButton, InspectorSaveProvider } from "./inspectorSave";
import { ExplainPolicy } from "./ExplainPolicy";
import { PolicySettingsEditor } from "./PolicySettingsEditor";
import { TemplatePolicySettingsEditor } from "./TemplatePolicySettingsEditor";
import { AssignmentsDialog } from "./PolicyBulkAssign";
import { ScriptRunStatus } from "./RemediationDeviceStatus";
import { formatRelative, InspectorErrorBoundary } from "./shared";
import {
  isEnrollmentPlatformRestrictionsObject,
} from "../../lib/enrollmentRestrictions";
import { WindowsUpdateRingEditor } from "./WindowsUpdateRingEditor";
import { FeatureUpdateProfileEditor } from "./FeatureUpdateProfileEditor";
import { isEnrollmentLimitObject } from "../../lib/enrollmentLimits";
import {
  autopilotDeviceSections,
  isAutopilotProfileObject,
} from "../../lib/autopilotProfile";
import { EnrollmentRestrictionsEditor } from "./EnrollmentRestrictionsEditor";
import { EnrollmentLimitEditor } from "./EnrollmentLimitEditor";
import { DefenderPolicyEditor } from "./DefenderPolicyEditor";
import { PurviewPolicyEditor } from "./PurviewPolicyEditor";
import { mdoCanDelete, PURVIEW_KINDS } from "../../lib/defender/mdoCatalog";
import { AutopilotProfileEditor } from "./AutopilotProfileEditor";
import { Win32AppEditor } from "./Win32AppEditor";
import { StoreAppEditor } from "./StoreAppEditor";
import { TenantAppIcon } from "./TenantAppIcon";
import { graphLargeIcon } from "../../lib/appIcon";
import { isWin32LobApp } from "../../lib/win32App";
import { isWinGetApp } from "../../lib/storeApp";
import { AutopilotOverviewSections } from "./AutopilotOverviewSections";
import { CloseButton } from "../ui/CloseButton";
import { AssignmentFilterEditor } from "./AssignmentFilterEditor";
import { PolicySetAssignments } from "./PolicySetAssignments";
import { PolicySetEditor } from "./PolicySetEditor";
import { ModalBackdrop, ModalClose } from "../ui/ModalBackdrop";

type InspectorTab = "overview" | "status" | "assignments" | "devices" | "payload";

/** Entra / Purview review objects carry their targeting inside the object, not as Graph assignments. */
// Policy sets are listed like reviews but have assignments and items like other Intune objects.
const isReviewKind = (kind: string) => kind !== "policySet" && (REVIEW_KINDS as readonly string[]).includes(kind);

function text(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function pretty(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function exportPayload(detail: GraphObjectDetail): Record<string, unknown> {
  const object = { ...(asRecord(detail.object) ?? {}) };
  delete object.assignments;
  return {
    ...object,
    ...(detail.settings?.length ? { settings: detail.settings } : {}),
    ...(detail.extras ? { extras: detail.extras } : {}),
    ...(detail.scriptText != null ? { scriptText: detail.scriptText } : {}),
    ...(detail.detectionScriptText != null
      ? { detectionScriptText: detail.detectionScriptText }
      : {}),
    ...(detail.remediationScriptText != null
      ? { remediationScriptText: detail.remediationScriptText }
      : {}),
  };
}

async function copyText(value: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(value);
    return;
  } catch {
    /* fall through */
  }
  const area = document.createElement("textarea");
  area.value = value;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.left = "-9999px";
  document.body.appendChild(area);
  area.select();
  const ok = document.execCommand("copy");
  document.body.removeChild(area);
  if (!ok) throw new Error("Clipboard copy was blocked.");
}

function ExportJsonDialog({
  open,
  title,
  json,
  onClose,
}: {
  open: boolean;
  title: string;
  json: string;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setCopied(false);
      setSaved(false);
      setCopyError(null);
    }
  }, [open]);

  async function copyJson() {
    setCopyError(null);
    try {
      await copyText(json);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch (err) {
      setCopyError(err instanceof Error ? err.message : "Could not copy JSON.");
    }
  }

  async function saveAs() {
    setCopyError(null);
    try {
      const path = await saveTextFile({
        contents: json,
        suggestedName: `${title.replace(/[<>:"/\\|?*]+/g, "-").slice(0, 120) || "object"}.json`,
        title: "Save object JSON as",
      });
      if (!path) return;
      setSaved(true);
      window.setTimeout(() => setSaved(false), 1600);
    } catch (err) {
      setCopyError(err instanceof Error ? err.message : "Could not save JSON.");
    }
  }

  if (!open) return null;

  return (
    <ModalBackdrop onDismiss={onClose}>
      <div
        className="axis-modal axis-modal-export"
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-json-title"
      >
        <div className="assignment-dialog-head">
          <div>
            <p className="axis-kicker">Raw JSON</p>
            <h2 id="export-json-title">{title}</h2>
            <p className="muted" style={{ margin: "0.35rem 0 0", fontSize: "0.75rem" }}>
              Everything Graph returned for this object, including fields the Overview does not
              surface. Copy puts it on the clipboard; Save as writes a file.
            </p>
          </div>
          <div className="device-actions">
            <button type="button" className="axis-btn axis-btn-primary" onClick={() => void saveAs()}>
              {saved ? "Saved" : "Save as"}
            </button>
            <button type="button" className="axis-btn" onClick={() => void copyJson()}>
              {copied ? "Copied" : "Copy JSON"}
            </button>
            <ModalClose />
          </div>
        </div>
        {copyError ? <div className="axis-alert axis-alert-danger">{copyError}</div> : null}
        <pre className="inspector-code export-json">{json}</pre>
      </div>
    </ModalBackdrop>
  );
}

function hasScript(detail: GraphObjectDetail): boolean {
  return Boolean(detail.scriptText || detail.detectionScriptText || detail.remediationScriptText);
}

function defaultInspectorTab(kind: string): InspectorTab {
  if (kind === "script:remediation" || kind.startsWith("script:platform-")) return "status";
  if (kind === "policySet" || kind.startsWith("script:")) {
    return "payload";
  }
  return "overview";
}

function applyDetailToEditor(
  detail: GraphObjectDetail | null,
  setScriptText: (value: string) => void,
  setDetectionText: (value: string) => void,
  setRemediationText: (value: string) => void,
  setScriptMeta: (value: ScriptMetaState) => void,
) {
  setScriptText(detail?.scriptText ?? "");
  setDetectionText(detail?.detectionScriptText ?? "");
  setRemediationText(detail?.remediationScriptText ?? "");
  setScriptMeta(scriptMetaFromDetail(detail));
}

type ScriptMetaState = {
  name: string;
  description: string;
  publisher: string;
  version: string;
  runAsUser: boolean;
  enforceSignatureCheck: boolean;
  runAs64Bit: boolean;
};

function scriptMetaFromDetail(detail: GraphObjectDetail | null): ScriptMetaState {
  const object = asRecord(detail?.object) ?? {};
  return {
    name: detail?.title ?? "",
    description: typeof object.description === "string" ? object.description : "",
    publisher: typeof object.publisher === "string" ? object.publisher : "",
    version: object.version == null || object.version === "" ? "" : String(object.version),
    runAsUser: object.runAsAccount === "user",
    enforceSignatureCheck: object.enforceSignatureCheck === true,
    runAs64Bit: object.runAs32Bit !== true,
  };
}

function scriptBaseline(detail: GraphObjectDetail) {
  return JSON.stringify({
    ...scriptMetaFromDetail(detail),
    script: detail.scriptText ?? "",
    detection: detail.detectionScriptText ?? "",
    remediation: detail.remediationScriptText ?? "",
  }, null, 2);
}

export function GraphObjectInspector({
  kind,
  id,
  fallbackTitle,
  eyebrow,
  onClose,
  popout = false,
  tenantApps,
  appLinks,
  appLinksReady,
  appLinksError,
  onAppLinksChanged,
  onSelectApp,
  summary,
}: {
  kind: string;
  id: string;
  fallbackTitle?: string;
  eyebrow?: string;
  onClose: () => void;
  /** Readable breakdown shown under the overview fields (review kinds). */
  summary?: ReactNode;
  popout?: boolean;
  tenantApps?: MobileAppSummary[];
  appLinks?: MobileAppDeleteLink[];
  appLinksReady?: boolean;
  appLinksError?: string | null;
  onAppLinksChanged?: () => void;
  onSelectApp?: (id: string) => void;
}) {
  const readOnly = useReadOnly();
  const cached = readCachedObjectDetail(kind, id);
  const identity = `${kind}\0${id}`;
  const beginDetail = useSessionRequest(identity);
  const beginAssignments = useSessionRequest(identity);
  const beginScriptSave = useSessionRequest(identity);
  const [detail, setDetail] = useState<GraphObjectDetail | null>(cached);
  const [loading, setLoading] = useState(!cached);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<InspectorTab>(() => defaultInspectorTab(kind));
  const [complianceRevision, setComplianceRevision] = useState(0);
  const [assignOpen, setAssignOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [scriptText, setScriptText] = useState(cached?.scriptText ?? "");
  const [detectionText, setDetectionText] = useState(cached?.detectionScriptText ?? "");
  const [remediationText, setRemediationText] = useState(cached?.remediationScriptText ?? "");
  const [scriptMeta, setScriptMeta] = useState(() => scriptMetaFromDetail(cached));
  const [saveBusy, setSaveBusy] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [assignmentDrafts, setAssignmentDrafts] = useState<AssignmentDraft[]>(
    () => readCachedAssignmentDrafts(kind, id) ?? [],
  );
  const [assignmentsLoading, setAssignmentsLoading] = useState(false);
  const [headerMenu, setHeaderMenu] = useState<ContextMenuState>(null);

  const [incoming, setIncoming] = useState<GraphObjectDetail | null>(null);
  const [assignmentError, setAssignmentError] = useState<string | null>(null);
  const draft = useRef<GraphObjectDetail | null>(null);
  const acceptDetail = useCallback((value: GraphObjectDetail | null, keepDraft = false) => {
    setIncoming(null);
    setDetail(value);
    if (!keepDraft) applyDetailToEditor(value, setScriptText, setDetectionText, setRemediationText, setScriptMeta);
  }, []);

  const readDetail = useCallback(async () => {
    const current = beginDetail();
    if (!current()) return;
    setLoading(true);
    setError(null);
    try {
      const response = await fetchGraphObjectDetail(kind, id);
      if (!current()) return;
      if (!response.detail || response.error) throw new Error(response.error || "Object unavailable.");
      const latest = response.detail;
      writeCachedObjectDetail(latest);
      if (draft.current && scriptBaseline(draft.current) !== scriptBaseline(latest)) {
        setIncoming(latest);
      } else {
        acceptDetail(latest, !!draft.current);
      }
    } catch (err) {
      if (!current()) return;
      clearCachedObject(kind, id);
      setIncoming(null);
      if (!draft.current) acceptDetail(null);
      const reason = err instanceof Error ? err.message : String(err);
      setError((draft.current ? "Refresh failed. Your draft is preserved. " : "") + reason);
    } finally {
      if (current()) setLoading(false);
    }
  }, [beginDetail, kind, id, acceptDetail]);

  useEffect(() => {
    setAssignOpen(false);
    setExportOpen(false);
    setSaveMessage(null);
    setSaveError(null);
    setSaveBusy(false);
    setTab(defaultInspectorTab(kind));
    acceptDetail(readCachedObjectDetail(kind, id));
    setAssignmentDrafts(readCachedAssignmentDrafts(kind, id) ?? []);
    void readDetail();
  }, [kind, id, acceptDetail, readDetail]);

  const assignments = useMemo(
    () => (Array.isArray(detail?.assignments) ? detail.assignments : []),
    [detail?.assignments],
  );

  const directAssignments = useMemo(() => assignments.filter((row) => !fromPolicySet(row)), [assignments]);
  useEffect(() => {
    const current = beginAssignments();
    setAssignmentError(null);
    if (detail && (detail.kind !== kind || detail.id !== id)) return;
    const cachedDrafts = readCachedAssignmentDrafts(kind, id);
    if (cachedDrafts) {
      setAssignmentDrafts(cachedDrafts);
      setAssignmentsLoading(false);
    }
    if (!detail || directAssignments.length === 0) {
      if (detail || !cachedDrafts) {
        setAssignmentDrafts([]);
        setAssignmentsLoading(false);
        if (detail && current()) writeCachedAssignmentDrafts(kind, id, []);
      }
      return;
    }
    if (!cachedDrafts) setAssignmentsLoading(true);
    void loadAssignmentWorkspace(
      kind,
      directAssignments,
      text(asRecord(detail.object)?.["@odata.type"]),
    )
      .then((response) => {
        if (!current()) return;
        setAssignmentDrafts(response.drafts);
        writeCachedAssignmentDrafts(kind, id, response.drafts);
      })
      .catch((err: unknown) => {
        if (!current()) return;
        setAssignmentDrafts([]);
        setAssignmentError("Assignment refresh failed. " + (err instanceof Error ? err.message : String(err)));
      })
      .finally(() => {
        if (current()) setAssignmentsLoading(false);
      });
  }, [kind, id, detail?.id, detail?.kind, directAssignments, beginAssignments]);

  const reloadDetail = useCallback(() => {
    clearCachedObject(kind, id);
    refreshDeployment(kind, id);
    if (kind === "compliancePolicy") setComplianceRevision(value => value + 1);
    return readDetail();
  }, [id, kind, readDetail]);

  useEffect(() => {
    function onRefresh(event: Event) {
      const refreshId = (event as CustomEvent<{ id?: unknown }>).detail?.id;
      if (refreshId === id) void reloadDetail();
    }
    window.addEventListener("axis:graph-object-refresh", onRefresh);
    return () => window.removeEventListener("axis:graph-object-refresh", onRefresh);
  }, [id, reloadDetail]);

  const scriptInfo = parseScriptInspectorKind(kind);
  const language = scriptInfo?.language ?? "powershell";
  const portalHref = intunePortalUrlForKind(kind, id, asRecord(detail?.object) ?? null);
  const extras = detail?.extras ?? null;
  const extrasRecord = asRecord(extras);
  const policySetItems = Array.isArray(extrasRecord?.items) ? extrasRecord.items : [];
  const payloadLabel =
    kind === "policySet"
      ? "Items"
      : detail && hasScript(detail)
        ? "Scripts"
        : "Settings";
  const settings = Array.isArray(detail?.settings) ? detail.settings : [];
  const objectRecord = asRecord(detail?.object);
  const templateReference =
    objectRecord && typeof objectRecord.templateReference === "object"
      ? (objectRecord.templateReference as Record<string, unknown>)
      : null;
  const templateBacked = Boolean(
    templateReference &&
      typeof templateReference.templateId === "string" &&
      templateReference.templateId.trim(),
  );
  const showRestrictionEditor =
    kind === "enrollmentConfiguration" &&
    isEnrollmentPlatformRestrictionsObject(asRecord(detail?.object));
  const showLimitEditor =
    kind === "enrollmentConfiguration" &&
    isEnrollmentLimitObject(asRecord(detail?.object));
  const showAutopilotProfileOverview =
    kind === "autopilotProfile" && isAutopilotProfileObject(asRecord(detail?.object));
  const showAutopilotDeviceOverview = kind === "autopilotDevice";
  // Only the ring family has a typed editor; the feature/quality/driver
  // profiles stay on the raw Graph view.
  const showRingEditor = kind === "windowsUpdate:rings";
  const showDefenderEditor = kind.startsWith("mdo:");
  const showPurviewEditor = PURVIEW_KINDS.has(kind);
  const showFeatureUpdateEditor = kind === "windowsUpdate:feature";
  const appIcon = kind === "mobileApp" ? graphLargeIcon(asRecord(detail?.object)) : null;
  const showWin32Editor = kind === "mobileApp" && isWin32LobApp(asRecord(detail?.object));
  const showStoreEditor = kind === "mobileApp" && isWinGetApp(asRecord(detail?.object));
  const deployment = hasDeploymentStatus(kind);
  const deploymentInspector = deployment || kind === "compliancePolicy";
  const showFacts = !summary && !showWin32Editor && !showStoreEditor && !showAutopilotDeviceOverview &&
    !showAutopilotProfileOverview && !showRestrictionEditor && !showLimitEditor &&
    !showDefenderEditor && !showPurviewEditor && !showRingEditor && !showFeatureUpdateEditor;
  const modified = text(objectRecord?.lastModifiedDateTime);
  const description = text(objectRecord?.description)?.trim();
  const platforms = platformDisplayName(text(objectRecord?.platforms) || text(objectRecord?.platform));
  const assignmentIssue = detail?.warnings.some(warning => warning.startsWith("Assignments:"));
  // No tab without content: kinds whose editor lives on Overview (rings, feature updates) and objects
  // with no settings, scripts or related data. Raw JSON still exposes the payload.
  const hideEmptySettingsTab =
    kind === "autopilotProfile" ||
    kind === "autopilotDevice" ||
    kind === "mobileApp" ||
    (detail != null &&
      kind !== "configurationPolicy" &&
      kind !== "deviceConfiguration" &&
      kind !== "compliancePolicy" &&
      kind !== "policySet" &&
      !scriptInfo &&
      !hasScript(detail) &&
      settings.length === 0 &&
      !extras);
  useEffect(() => {
    if (tab === "payload" && hideEmptySettingsTab) setTab("overview");
  }, [tab, hideEmptySettingsTab]);
  const dependencyApp: MobileAppSummary | null =
    kind === "mobileApp" && detail
      ? {
          id: detail.id,
          displayName: detail.title || fallbackTitle || "App",
          odataType:
            typeof objectRecord?.["@odata.type"] === "string"
              ? objectRecord["@odata.type"]
              : null,
        }
      : null;
  const dependencyNames = new Map((tenantApps ?? []).map((item) => [item.id.toLowerCase(), item.displayName]));
  const dependencyPane = dependencyApp ? (
    <AppDependencyPane
      app={dependencyApp}
      apps={tenantApps ?? []}
      links={appLinks ?? []}
      names={dependencyNames}
      ready={appLinksReady ?? false}
      error={appLinksError ?? null}
      onSelectApp={onSelectApp}
      onChanged={onAppLinksChanged ?? (() => undefined)}
    />
  ) : null;
  const inspectorTabs: Array<[InspectorTab, string]> = [
    ["overview", showWin32Editor || showStoreEditor ? "App editor" : "Overview"],
    ...(deploymentInspector ||
    kind === "script:remediation" ||
    kind.startsWith("script:platform-")
      ? ([["status", kind === "mobileApp" ? "Install status" : "Device status"]] as Array<[InspectorTab, string]>)
      : []),
    ...(isReviewKind(kind)
      ? []
      : ([
          [
            "assignments",
            `Assignments (${
              kind === "enrollmentConfiguration" && !assignmentsLoading
                ? assignmentDrafts.length + assignments.length - directAssignments.length
                : assignments.length
            })`,
          ],
        ] as Array<[InspectorTab, string]>)),
    ...(kind === "autopilotProfile"
      ? ([["devices", "Assigned devices"]] as Array<[InspectorTab, string]>)
      : []),
    ...(hideEmptySettingsTab
      ? []
      : ([
          [
            "payload",
            `${payloadLabel}${
              kind === "policySet"
                ? policySetItems.length
                  ? ` (${policySetItems.length})`
                  : ""
                : settings.length
                  ? ` (${settings.length})`
                  : ""
            }`,
          ],
        ] as Array<[InspectorTab, string]>)),
  ];
  const supportsRemediationSchedule = kind === "script:remediation";
  const canEditScripts = Boolean(scriptInfo);
  const canAssign = kind !== "autopilotDevice" && !isReviewKind(kind);
  const exportJson = detail ? pretty(exportPayload(detail)) : "";
  const savedMeta = scriptMetaFromDetail(detail);
  const dirty =
    canEditScripts &&
    (scriptText !== (detail?.scriptText ?? "") ||
      detectionText !== (detail?.detectionScriptText ?? "") ||
      remediationText !== (detail?.remediationScriptText ?? "") ||
      scriptMeta.name !== savedMeta.name ||
      scriptMeta.description !== savedMeta.description ||
      scriptMeta.publisher !== savedMeta.publisher ||
      scriptMeta.runAsUser !== savedMeta.runAsUser ||
      scriptMeta.enforceSignatureCheck !== savedMeta.enforceSignatureCheck ||
      scriptMeta.runAs64Bit !== savedMeta.runAs64Bit);
  draft.current = dirty && detail?.id === id && detail.kind === kind ? detail : null;
  useInspectorDirty(`script:${kind}:${id}`, dirty);

  const saveScripts = useCallback(async () => {
    const current = beginScriptSave();
    if (!detail || !current() || incoming || loading || saveBusy || readOnly || !dirty) return;
    setSaveBusy(true);
    setSaveError(null);
    setSaveMessage(null);
    try {
      const live = await fetchGraphObjectDetail(kind, id);
      if (!current()) return;
      if (!live.detail || live.error) throw new Error(live.error || "Could not verify the current script.");
      if (scriptBaseline(live.detail) !== scriptBaseline(detail)) {
        setIncoming(live.detail);
        return;
      }
      const response = await updateScriptContent({
        kind: detail.kind,
        id: detail.id,
        displayName: scriptMeta.name.trim() || detail.title,
        description: scriptMeta.description,
        publisher: scriptMeta.publisher,
        runAsAccount: scriptMeta.runAsUser ? "user" : "system",
        runAs32Bit: scriptInfo?.supports32Bit ? !scriptMeta.runAs64Bit : null,
        enforceSignatureCheck: scriptInfo?.supportsSignature ? scriptMeta.enforceSignatureCheck : null,
        scriptText: scriptInfo?.isPlatform ? scriptText : null,
        detectionScriptText:
          scriptInfo?.isRemediation || scriptInfo?.isCompliance ? detectionText : null,
        remediationScriptText: scriptInfo?.isRemediation ? remediationText : null,
      });
      if (!current()) return;
      if (!response.ok) {
        setSaveError(response.error ?? "Save failed");
        return;
      }
      const next = {
        ...detail,
        title: scriptMeta.name.trim() || detail.title,
        object: {
          ...detail.object,
          displayName: scriptMeta.name.trim() || detail.title,
          description: scriptMeta.description,
          publisher: scriptMeta.publisher,
          runAsAccount: scriptMeta.runAsUser ? "user" : "system",
          ...(scriptInfo?.supports32Bit ? { runAs32Bit: !scriptMeta.runAs64Bit } : {}),
          ...(scriptInfo?.supportsSignature
            ? { enforceSignatureCheck: scriptMeta.enforceSignatureCheck }
            : {}),
        },
        scriptText: detail.scriptText != null || scriptText ? scriptText : detail.scriptText,
        detectionScriptText:
          detail.detectionScriptText != null || detectionText
            ? detectionText
            : detail.detectionScriptText,
        remediationScriptText:
          detail.remediationScriptText != null || remediationText
            ? remediationText
            : detail.remediationScriptText,
      };
      writeCachedObjectDetail(next);
      setDetail(next);
      requestObjectRefresh(detail.id);
      setSaveMessage("Saved to Graph.");
    } catch (err) {
      if (current()) setSaveError(err instanceof Error ? err.message : "Save failed");
    } finally {
      if (current()) setSaveBusy(false);
    }
  }, [
    beginScriptSave, kind, id, incoming, loading, saveBusy, readOnly, dirty,
    detectionText,
    detail,
    remediationText,
    scriptInfo?.isCompliance,
    scriptInfo?.isPlatform,
    scriptInfo?.isRemediation,
    scriptInfo?.supports32Bit,
    scriptInfo?.supportsSignature,
    scriptMeta,
    scriptText,
  ]);

  const scriptSaveAction = useMemo(() => {
    if (!canEditScripts || !detail) return null;
    return {
      onSave: () => void saveScripts(),
      disabled: saveBusy || loading || !!incoming || !dirty,
      busy: saveBusy,
    };
  }, [canEditScripts, detail, dirty, saveBusy, saveScripts, loading, incoming]);

  function handleClose() {
    requestLeave(() => {
      if (popout) {
        void closeThisWindow();
        return;
      }
      onClose();
    });
  }

  return (
    <InspectorSaveProvider action={scriptSaveAction}>
    <div className={"stack inspector-body" + (deploymentInspector ? " deployment-inspector" : "")}>
      <div className="inspector-chrome">
      <PageHeader
        eyebrow={popout ? "Popout" : eyebrow ?? (deploymentInspector ? undefined : "Inspector")}
        platformChips={false}
        title={detail?.title ?? fallbackTitle ?? "Object"}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setHeaderMenu({
            x: event.clientX,
            y: event.clientY,
            items: [
              {
                id: "refresh",
                label: "Refresh",
                run: () => requestObjectRefresh(id),
              },
            ],
          });
        }}
        actions={
          <div className="device-actions object-actions">
            <InspectorSaveButton hideWhenDisabled={deploymentInspector && tab !== "payload" && (tab !== "overview" || showFacts)} />
            {detail && detail.id === id && detail.kind === kind && !loading && !error &&
              <ExplainPolicy key={identity} detail={detail} />}
            {canAssign && detail && !readOnly && (
              <button type="button" className="axis-btn" onClick={() => setAssignOpen(true)}>
                Edit assignments
              </button>
            )}
            <ObjectScopeTagsButton target={{ id, kind, title: detail?.title ?? fallbackTitle ?? "this object" }} />
            {detail && (
              <button type="button" className="axis-btn" title="View and export the Graph payload"
                onClick={() => setExportOpen(true)}>
                Raw JSON
              </button>
            )}
            <div className="device-actions object-tools">
              <button type="button" className="axis-btn axis-btn-icon" disabled={loading}
                title="Refresh this object" aria-label="Refresh" onClick={() => void reloadDetail()}>
                <RefreshIcon />
              </button>
              {!popout && (
                <button type="button" className="axis-btn axis-btn-icon" title="Pop out" aria-label="Pop out"
                  onClick={() => void popOutObject(kind, id, detail?.title ?? fallbackTitle)}>
                  <svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor"
                    strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M8 4H3v13h13v-5M11 3h6v6M17 3 9 11" />
                  </svg>
                </button>
              )}
              {portalHref && <OpenInIntune href={portalHref} label={detail?.title ?? fallbackTitle} />}
              {(!showDefenderEditor || mdoCanDelete(kind, asRecord(detail?.object) ?? {})) && (
                <ObjectDeleteButton target={{ id, kind, title: detail?.title ?? fallbackTitle ?? "this object" }}
                  onDeleted={() => handleClose()} />
              )}
            </div>
            {popout ? (
              <button type="button" className="axis-btn" onClick={handleClose}>
                Close window
              </button>
            ) : (
              <CloseButton onClick={handleClose} />
            )}
          </div>
        }
      />
      <ContextMenu state={headerMenu} onClose={() => setHeaderMenu(null)} />
      {loading && !detail ? <p className="muted">Loading Graph object…</p> : null}
      {error ? <div className="axis-alert axis-alert-danger">{error}</div> : null}
      {assignmentError && <div role="alert" className="axis-alert axis-alert-warning">{assignmentError}</div>}
      {incoming && <div role="alert" className="axis-alert axis-alert-warning">
        Graph has a different script. Saving is paused until you choose a version.
        <details><summary>Compare Graph values with your draft</summary>
          <pre>{scriptBaseline(incoming)}</pre>
        </details>
        <button className="axis-btn" onClick={() => acceptDetail(incoming, true)}>Keep my draft for the next save</button>
        <button className="axis-btn" onClick={() => acceptDetail(incoming)}>Discard draft and load Graph</button>
      </div>}
      {saveError ? <div className="axis-alert axis-alert-danger">{saveError}</div> : null}
      {saveMessage && <small className="muted" role="status">{saveMessage}</small>}
      {detail?.warnings?.length ? (
        <div className="axis-alert axis-alert-warning">{detail.warnings.join(" · ")}</div>
      ) : null}
      {detail ? (
        <div className="tab-row">
          {inspectorTabs.map(([tabId, label]) => (
            <button
              key={tabId}
              type="button"
              className={`tab-btn${tab === tabId ? " active" : ""}`}
              aria-current={tab === tabId ? "page" : undefined}
              aria-label={label}
              onClick={() => setTab(tabId)}
            >
              {deploymentInspector && tabId === "status"
                ? <><span className="status-prefix">{kind === "mobileApp" ? "Install" : "Device"} </span>status</>
                : label}
            </button>
          ))}
        </div>
      ) : null}
      </div>
      <div className="inspector-scroll">
      {detail ? (
        <>
          {deployment && (tab === "overview" || tab === "status") && detail.id === id && (
            <DeploymentStatus key={identity} kind={kind} id={id}
              details={tab === "status"} open={() => setTab("status")} />
          )}
          {kind === "compliancePolicy" && (tab === "overview" || tab === "status") && detail.id === id && (
            <CompliancePolicyStatus key={identity + complianceRevision} policyId={id}
              summary={asRecord(extrasRecord?.deviceStatusOverview)} overviewOnly={tab === "overview"} open={() => setTab("status")} />
          )}
          {tab === "overview" || showWin32Editor || showStoreEditor || showRingEditor ? (
            <section className={"axis-panel" + (showFacts ? " object-facts" : "")} hidden={tab !== "overview"}
              style={showFacts ? undefined : { padding: "0.85rem" }}>
              {appIcon && !showWin32Editor && !showStoreEditor ? (
                <div className="device-field" style={{ marginBottom: "0.85rem" }}>
                  <span>Icon</span>
                  <TenantAppIcon mimeType={appIcon.iconType} value={appIcon.iconValue} />
                </div>
              ) : null}
              {summary}
              {showFacts && <div className="object-overview">
                <div className="overview-heading">
                  <h2>{kind === "mobileApp" ? "App details" : deploymentInspector ? "Policy details" : "Details"}</h2>
                  {!hideEmptySettingsTab && (
                    <button type="button" className="overview-link" onClick={() => setTab("payload")}>
                      View {payloadLabel.toLowerCase()}{kind === "policySet" ? " (" + policySetItems.length + ")" : settings.length ? " (" + settings.length + ")" : ""}
                    </button>
                  )}
                </div>
                {description && <p>{description}</p>}
                <dl>
                  {platforms && <div><dt>Platform</dt><dd>{platforms}</dd></div>}
                  {kind === "mobileApp" && text(objectRecord?.publisher) && <div><dt>Publisher</dt><dd>{text(objectRecord?.publisher)}</dd></div>}
                  {modified && <div><dt>Last modified</dt><dd title={new Date(modified).toLocaleString()}>{formatRelative(modified)}</dd></div>}
                  <div className="overview-id"><dt>Object ID</dt><dd>{detail.id}</dd></div>
                </dl>
                {!isReviewKind(kind) && <div className="overview-assignments">
                  <div className="overview-heading">
                    <h2>Assignments{!assignmentIssue && assignments.length > 0 ? " (" + assignments.length + ")" : ""}</h2>
                    <button type="button" className="overview-link" onClick={() => setTab("assignments")}>
                      {assignmentIssue ? "Check assignments" : "View assignments"}
                    </button>
                  </div>
                  {assignmentsLoading && !assignmentDrafts.length ? <p className="muted">Reading assignments…</p>
                    : !assignmentIssue && !assignments.length && <p className="muted">No assignments</p>}
                  {assignmentDrafts.slice(0, 3).map((draft, i) => {
                    const group = draft.targetKind === "group" || draft.targetKind === "exclusionGroup";
                    const filter = assignmentFilterLabel(draft);
                    return <div className="overview-target" key={i}>
                      {group && kind !== "mobileApp" ? <>
                        <span>{draft.targetKind === "exclusionGroup" ? "Exclude" : "Include"}</span>
                        <div>{draft.groupName || draft.groupId || "Group"}
                          {filter && <small>{filter}</small>}
                        </div>
                      </> : summarizeAssignmentDraft(draft, { supportsIntent: kind === "mobileApp" })}
                    </div>;
                  })}
                  {assignmentDrafts.length > 3 && <p className="muted">+{assignmentDrafts.length - 3} more</p>}
                  {assignments.length > directAssignments.length && <p className="muted">{assignments.length - directAssignments.length} from policy sets</p>}
                </div>}
              </div>}
              {showRingEditor ? (
                <WindowsUpdateRingEditor ringId={detail.id} onSaved={() => void reloadDetail()} />
              ) : null}
              {showFeatureUpdateEditor ? (
                <FeatureUpdateProfileEditor
                  profileId={detail.id}
                  onSaved={() => void reloadDetail()}
                />
              ) : null}
              {showRestrictionEditor ? (
                <EnrollmentRestrictionsEditor
                  policyId={detail.id}
                  object={asRecord(detail.object)}
                />
              ) : null}
              {showDefenderEditor ? (
                <DefenderPolicyEditor kind={kind} id={detail.id} object={asRecord(detail.object) ?? {}} />
              ) : null}
              {showPurviewEditor ? (
                <PurviewPolicyEditor kind={kind} id={detail.id} object={asRecord(detail.object) ?? {}} />
              ) : null}
              {showLimitEditor ? (
                <EnrollmentLimitEditor
                  policyId={detail.id}
                  object={asRecord(detail.object)}
                />
              ) : null}
              {showAutopilotProfileOverview ? (
                <AutopilotProfileEditor
                  profileId={detail.id}
                  object={asRecord(detail.object)}
                />
              ) : null}
              {showWin32Editor ? (
                <Win32AppEditor appId={detail.id} object={asRecord(detail.object)}>
                  {dependencyPane}
                </Win32AppEditor>
              ) : null}
              {showStoreEditor ? (
                <StoreAppEditor appId={detail.id} object={asRecord(detail.object)}>
                  {dependencyPane}
                </StoreAppEditor>
              ) : null}
              {kind === "mobileApp" && !showWin32Editor && !showStoreEditor ? (
                <div className="win32-panes">{dependencyPane}</div>
              ) : null}
              {showAutopilotDeviceOverview ? (
                <AutopilotOverviewSections
                  sections={autopilotDeviceSections(asRecord(detail.object))}
                />
              ) : null}
            </section>
          ) : null}
          {tab === "status" &&
          (kind === "script:remediation" || kind.startsWith("script:platform-")) ? (
            <ScriptRunStatus kind={kind} scriptId={detail.id} />
          ) : null}
          {tab === "devices" && kind === "autopilotProfile" ? (
            <AutopilotAssignedDevices profileId={detail.id} />
          ) : null}
          {tab === "assignments" ? (
            <section className="axis-panel" style={{ padding: "0.85rem" }}>
              {kind === "enrollmentConfiguration" &&
              showLimitEditor &&
              (graphHasAllUsersTarget(directAssignments) || graphHasAllDevicesTarget(directAssignments)) &&
              assignmentDrafts.length === 0 ? (
                <div className="axis-alert axis-alert-info" style={{ marginBottom: "0.75rem" }}>
                  Graph reports an All users or All devices assignment (often the tenant default).
                  Device limit restrictions are group-scoped — open Update assignments to set
                  groups.
                </div>
              ) : null}
              {kind === "enrollmentConfiguration" &&
              !showLimitEditor &&
              graphHasAllDevicesTarget(directAssignments) &&
              assignmentDrafts.length === 0 ? (
                <div className="axis-alert axis-alert-info" style={{ marginBottom: "0.75rem" }}>
                  Graph reports an All devices assignment (often the tenant default). Enrollment
                  restrictions are user-scoped — open Update assignments to set users or groups.
                </div>
              ) : null}
              <div className="device-toolbar">
                <strong>Direct assignments ({directAssignments.length})</strong>
                {canAssign && !readOnly ? (
                  <button
                    type="button"
                    className="axis-btn axis-btn-primary"
                    title={readOnly ? READ_ONLY_WRITE_HINT : undefined}
                    onClick={() => setAssignOpen(true)}
                  >
                    Update direct assignments
                  </button>
                ) : null}
              </div>
              {assignmentsLoading ? (
                <p className="muted" style={{ marginTop: "0.75rem" }}>
                  Resolving group names…
                </p>
              ) : null}
              {!assignmentsLoading && directAssignments.length !== assignmentDrafts.length && (
                <p className="muted">Some targets could not be displayed. Export JSON to view all assignments.</p>
              )}
              {!assignmentsLoading && assignmentDrafts.length > 0 ? (
                <ul className="assignment-rows" style={{ marginTop: "0.75rem" }}>
                  {assignmentDrafts.map((draft, index) => (
                    <li key={`${draft.targetKind}:${draft.groupId}:${index}`} className="assignment-row">
                      {summarizeAssignmentDraft(draft, {
                        supportsIntent: kind === "mobileApp",
                        objectOdataType: text(asRecord(detail?.object)?.["@odata.type"]),
                        supportsSchedule: supportsRemediationSchedule,
                      })}
                    </li>
                  ))}
                </ul>
              ) : null}
              <PolicySetAssignments kind={kind} id={detail.id} title={detail.title} assignments={assignments} />
            </section>
          ) : null}
          <div className="stack" hidden={tab !== "payload" || hideEmptySettingsTab}>
              {canEditScripts ? (
                <section className="axis-panel" style={{ padding: "1rem 1.1rem" }}>
                  <div className="inspector-form">
                    <div className="inspector-form-section">
                      <h2>Basics</h2>
                      <div className="inspector-form-grid">
                        <label className="inspector-form-row">
                          <span>Name</span>
                          <input
                            className="axis-input"
                            value={scriptMeta.name}
                            disabled={saveBusy || readOnly}
                            onChange={(event) =>
                              setScriptMeta((current) => ({ ...current, name: event.target.value }))
                            }
                          />
                        </label>
                        <label className="inspector-form-row">
                          <span>Description</span>
                          <input
                            className="axis-input"
                            value={scriptMeta.description}
                            disabled={saveBusy || readOnly}
                            onChange={(event) =>
                              setScriptMeta((current) => ({
                                ...current,
                                description: event.target.value,
                              }))
                            }
                          />
                        </label>
                        <label className="inspector-form-row">
                          <span>Publisher</span>
                          <input
                            className="axis-input"
                            value={scriptMeta.publisher}
                            placeholder="No Publisher"
                            disabled={saveBusy || readOnly}
                            onChange={(event) =>
                              setScriptMeta((current) => ({
                                ...current,
                                publisher: event.target.value,
                              }))
                            }
                          />
                        </label>
                        <div className="inspector-form-row">
                          <span className="inspector-form-label">Version</span>
                          <span className="inspector-form-static">{scriptMeta.version || "—"}</span>
                        </div>
                      </div>
                    </div>
                    <div className="inspector-form-section">
                      <h2>Settings</h2>
                      <div className="inspector-form-grid">
                        {scriptInfo?.isRemediation ? (
                          <>
                            <span className="inspector-form-label">Detection script</span>
                            <span className="inspector-form-static">
                              {detectionText.trim() ? "Yes" : "No"}
                            </span>
                            <span className="inspector-form-label">Remediation script</span>
                            <span className="inspector-form-static">
                              {remediationText.trim() ? "Yes" : "No"}
                            </span>
                          </>
                        ) : null}
                        <ScriptRunSettingsFields
                          runAsUser={scriptMeta.runAsUser}
                          onRunAsUserChange={(runAsUser) =>
                            setScriptMeta((current) => ({ ...current, runAsUser }))
                          }
                          enforceSignatureCheck={scriptMeta.enforceSignatureCheck}
                          onEnforceSignatureCheckChange={(enforceSignatureCheck) =>
                            setScriptMeta((current) => ({ ...current, enforceSignatureCheck }))
                          }
                          runAs64Bit={scriptMeta.runAs64Bit}
                          onRunAs64BitChange={(runAs64Bit) =>
                            setScriptMeta((current) => ({ ...current, runAs64Bit }))
                          }
                          showSignature={Boolean(scriptInfo?.supportsSignature)}
                          show64Bit={Boolean(scriptInfo?.supports32Bit)}
                          disabled={saveBusy || readOnly}
                        />
                      </div>
                    </div>
                  </div>
                </section>
              ) : null}
              {scriptInfo?.isPlatform ? (
                <section className="axis-panel" style={{ padding: "0.85rem" }}>
                  <h2 style={{ margin: "0 0 0.5rem", fontSize: "0.85rem" }}>Script</h2>
                  <ScriptCodeEditor
                    value={scriptText}
                    onChange={setScriptText}
                    language={language}
                    ariaLabel="Script body"
                    lintRole="platform"
                    readOnly={readOnly || saveBusy}
                  />
                </section>
              ) : null}
              {scriptInfo?.isRemediation || scriptInfo?.isCompliance ? (
                <section className="axis-panel" style={{ padding: "0.85rem" }}>
                  <h2 style={{ margin: "0 0 0.5rem", fontSize: "0.85rem" }}>Detection</h2>
                  <ScriptCodeEditor
                    value={detectionText}
                    onChange={setDetectionText}
                    language={language}
                    ariaLabel="Detection script"
                    lintRole="detection"
                    readOnly={readOnly || saveBusy}
                  />
                </section>
              ) : null}
              {scriptInfo?.isRemediation ? (
                <section className="axis-panel" style={{ padding: "0.85rem" }}>
                  <h2 style={{ margin: "0 0 0.5rem", fontSize: "0.85rem" }}>Remediation</h2>
                  <ScriptCodeEditor
                    value={remediationText}
                    onChange={setRemediationText}
                    language={language}
                    ariaLabel="Remediation script"
                    lintRole="remediation"
                    readOnly={readOnly || saveBusy}
                  />
                </section>
              ) : null}
              {kind === "deviceConfiguration" ? (
                detail.object["@odata.type"] === ringType
                  ? <WindowsUpdateRingEditor ringId={detail.id} onSaved={() => void reloadDetail()} />
                  : <DeviceConfigurationEditor key={detail.id} object={detail.object} onSaved={() => void reloadDetail()} />
              ) : kind === "configurationPolicy" ? (
                <section className="axis-panel" style={{ padding: "0.85rem" }}>
                  <InspectorErrorBoundary>
                    {templateBacked ? (
                      <TemplatePolicySettingsEditor
                        policyId={detail.id}
                        object={detail.object}
                        settings={settings}
                        onSaved={() => void reloadDetail()}
                      />
                    ) : (
                      <PolicySettingsEditor
                        policyId={detail.id}
                        object={detail.object}
                        settings={settings}
                        onSaved={() => void reloadDetail()}
                      />
                    )}
                  </InspectorErrorBoundary>
                </section>
              ) : settings.length > 0 ? (
                <section className="axis-panel" style={{ padding: "0.85rem" }}>
                  <h2 style={{ margin: "0 0 0.5rem", fontSize: "0.85rem" }}>
                    Setting instances ({settings.length})
                  </h2>
                  <CatalogSettingInstances settings={settings} />
                </section>
              ) : null}
              {kind === "assignmentFilter" ? (
                <AssignmentFilterEditor id={detail.id} object={asRecord(detail.object)} />
              ) : null}
              {kind === "policySet" ? (
                Array.isArray(extrasRecord?.items) ? (
                  <PolicySetEditor key={detail.id} id={detail.id} object={asRecord(detail.object)} items={policySetItems} />
                ) : <div role="alert" className="axis-alert axis-alert-danger">Graph did not return the members. Refresh before editing this set.</div>
              ) : kind === "compliancePolicy" ? (
                <ComplianceSettingsView
                  policyId={detail.id}
                  object={detail.object}
                  extras={extras}
                  onSaved={() => void reloadDetail()}
                />
              ) : extras && kind !== "mobileApp" ? (
                <section className="axis-panel" style={{ padding: "0.85rem" }}>
                  <h2 style={{ margin: "0 0 0.5rem", fontSize: "0.85rem" }}>Related Graph data</h2>
                  <pre className="inspector-code">{pretty(extras)}</pre>
                </section>
              ) : null}
            </div>
        </>
      ) : null}
      </div>
      {canAssign ? (
        <AssignmentsDialog
          open={assignOpen && Boolean(detail)}
          kind={kind}
          policies={
            detail
              ? [
                  {
                    id: detail.id,
                    name: detail.title,
                    odataType: text(asRecord(detail.object)?.["@odata.type"]),
                  },
                ]
              : []
          }
          onClose={() => setAssignOpen(false)}
          onSaved={() => {
            setAssignOpen(false);
            void reloadDetail();
          }}
        />
      ) : null}
      <ExportJsonDialog
        open={exportOpen && Boolean(detail)}
        title={detail?.title ?? fallbackTitle ?? "Object"}
        json={exportJson}
        onClose={() => setExportOpen(false)}
      />
    </div>
    </InspectorSaveProvider>
  );
}
