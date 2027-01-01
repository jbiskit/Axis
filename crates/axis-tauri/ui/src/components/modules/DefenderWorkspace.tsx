import { scorePercent, type SecureScoreSnapshot } from "../../types/glance";
import { useState, type ReactNode } from "react";
import {
  MDO_CREATE_KINDS,
  MDO_RULE_KINDS,
  mdoCanDelete,
  useMdoCatalog,
} from "../../lib/defender/mdoCatalog";
import { WriteActionButton } from "../../lib/readOnly";
import { setExchangeEnabled, type ReviewKind } from "../../lib/tauri";
import { DefenderCreateDialog, DefenderImportDialog } from "./DefenderCreateDialog";
import { DefenderOverview } from "./DefenderOverview";
import {
  asList,
  asRecord,
  counted,
  humanize,
  isoDate,
  ReviewSections,
  ReviewWorkbench,
  type ReviewColumn,
  type ReviewField,
  type ReviewHelpers,
  type ReviewRow,
  type ReviewSection,
} from "./ReviewWorkbench";

const EXCHANGE_NOTE =
  "Read and changed through the Exchange Online admin API (not Graph). Needs Axis signed in with your own app registration that has the Office 365 Exchange Online delegated permission Exchange.Manage, with admin consent.";
const MDO_PLAN_NOTE = `${EXCHANGE_NOTE} Only tenants licensed for Defender for Office 365 Plan 1 or higher have these policies.`;

const title = (row: ReviewRow) =>
  String(row.Name ?? row.Value ?? row.Domain ?? row.DeviceName ?? row.title ?? row.name ?? row.Identity ?? row.id ?? "Untitled").trim();
const rule = (row: ReviewRow) => asRecord(row.rule);
const modified = (row: ReviewRow) => isoDate(row.WhenChangedUTC ?? row.WhenChanged ?? row.LastModifiedDateTime);

/** Rule state wins; a default policy has no rule and applies to everyone; a custom policy without a rule applies to nobody. */
function status(row: ReviewRow): string {
  const state = rule(row).State ?? row.State;
  if (state) return humanize(state);
  if (row.IsDefault) return row.Enabled === false ? "Off" : "On (default)";
  return "No rule";
}

function appliesTo(row: ReviewRow): string {
  if (row.IsDefault) return "Everyone";
  const scope = row.rule ? rule(row) : row;
  // Outbound spam rules scope senders (From*), every other rule recipients (SentTo*).
  const count = (...keys: string[]) => keys.reduce((sum, key) => sum + asList(scope[key]).length, 0);
  return (
    counted([
      [count("SentTo", "From"), "user"],
      [count("SentToMemberOf", "FromMemberOf"), "group"],
      [count("RecipientDomainIs", "SenderDomainIs"), "domain"],
    ]) || ""
  );
}

function priority(row: ReviewRow): string {
  const value = rule(row).Priority ?? row.Priority;
  if (value != null) return String(value);
  return row.IsDefault ? "Lowest" : "";
}

function fieldValue(value: unknown): string | string[] {
  if (value == null) return "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.map((item) => (typeof item === "object" ? JSON.stringify(item) : String(item)));
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

const SKIP = new Set(["id", "rule", "rules", "Guid", "ExchangeObjectId", "Id", "Identity", "Name"]);

/** Exchange cmdlet properties have no published copy, so labels are humanized parameter names. */
function settingFields(row: ReviewRow, editable: Set<string> = new Set()): ReviewField[] {
  return Object.entries(row)
    .filter(([key]) => !SKIP.has(key) && !editable.has(key))
    .map(([key, value]) => ({ label: humanize(key), value: fieldValue(value) }));
}

/** Read-only facts beside the inspector's editor: what the catalog doesn't make editable. */
export function DefenderDetails({ kind, row }: { kind: string; row: ReviewRow }) {
  const entry = useMdoCatalog()?.[kind];
  if (!entry) return null;
  const editable = new Set([
    ...Object.keys(entry.params),
    ...Object.keys(entry.ruleParams ?? {}),
    "State",
    "EndUserQuarantinePermissions",
  ]);
  return <ReviewSections sections={[{ title: "Details", fields: settingFields(row, editable) }]} />;
}

/** New and Import in the page header. */
function DefenderPageActions({ page, helpers }: { page: DefenderPage; helpers: ReviewHelpers }) {
  const [open, setOpen] = useState<"create" | "import" | null>(null);
  const close = () => setOpen(null);
  return (
    <>
      {page.kind !== "mdo:dkim" ? (
        <WriteActionButton type="button" className="axis-btn" onClick={() => setOpen("import")}>
          Import JSON
        </WriteActionButton>
      ) : null}
      <WriteActionButton type="button" className="axis-btn axis-btn-primary" onClick={() => setOpen("create")}>
        New
      </WriteActionButton>
      {open === "create" ? (
        <DefenderCreateDialog kind={page.kind} title={`New ${page.noun ?? "item"}`} helpers={helpers} onClose={close} />
      ) : null}
      {open === "import" ? (
        <DefenderImportDialog kind={page.kind} title={`Import into ${page.title}`} helpers={helpers} onClose={close} />
      ) : null}
    </>
  );
}

/** Bulk on/off: the rule's state, or a preset's. */
export function EnableActions({ kind, rows, helpers }: { kind: string; rows: ReviewRow[]; helpers: ReviewHelpers }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function toggle(enabled: boolean) {
    setBusy(true);
    setError(null);
    try {
      const results = await setExchangeEnabled(kind, rows.map((row) => String(row.id)), enabled);
      const failed = results.filter((result) => result.error);
      const named = (id?: string) => title(rows.find((row) => row.id === id) ?? {});
      if (failed.length) setError(failed.map((result) => `${named(result.id)}: ${result.error}`).join(" "));
      helpers.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <WriteActionButton type="button" className="axis-btn" disabled={busy} onClick={() => void toggle(true)}>
        Turn on
      </WriteActionButton>
      <WriteActionButton type="button" className="axis-btn" disabled={busy} onClick={() => void toggle(false)}>
        Turn off
      </WriteActionButton>
      {error ? <span className="axis-alert axis-alert-danger">{error}</span> : null}
    </>
  );
}

const POLICY_COLUMNS: ReviewColumn[] = [
  { key: "status", label: "Status", value: status },
  { key: "priority", label: "Priority", value: priority },
  { key: "appliesTo", label: "Applies to", value: appliesTo },
  { key: "modified", secondary: true, label: "Modified", value: modified },
];

// Graph-backed pages (Secure Score, hunting, Intune policies).

const num = (value: unknown) => (typeof value === "number" ? value : Number(value) || 0);
const stripHtml = (value: unknown) =>
  String(value ?? "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
const current = (row: ReviewRow) => asRecord(row.current);
const points = (row: ReviewRow) => `${num(current(row).score)} / ${num(row.maxScore)}`;

function secureScoreHeadline(rows: ReviewRow[]) {
  const snapshot = rows[0]?.secureScore as SecureScoreSnapshot | undefined;
  const percent = scorePercent(snapshot);
  return (
    <div className="axis-panel axis-panel-padded">
      <p className="axis-kicker">Current score</p>
      <h2 style={{ margin: 0 }}>
        {snapshot && percent != null ? percent.toFixed(1) + "% · " + snapshot.currentScore + " / " + snapshot.maxScore : "Unavailable"}
      </h2>
      {snapshot?.createdDateTime && <p className="muted">Microsoft snapshot · {new Date(snapshot.createdDateTime).toLocaleDateString()}</p>}
    </div>
  );
}

const secureScoreSections = (row: ReviewRow): ReviewSection[] => [
  {
    title: "Control",
    fields: [
      { label: "Points", value: points(row) },
      { label: "Status", value: stripHtml(current(row).implementationStatus) },
      { label: "Category", value: String(row.controlCategory ?? "") },
      { label: "Service", value: String(row.service ?? "") },
      { label: "Tier", value: String(row.tier ?? "") },
      { label: "Rank", value: row.rank != null ? String(row.rank) : "" },
      { label: "User impact", value: String(row.userImpact ?? "") },
      { label: "Implementation cost", value: String(row.implementationCost ?? "") },
      { label: "Threats", value: asList(row.threats).map(humanize) },
    ],
  },
  {
    title: "Remediation",
    fields: [
      { label: "What to do", value: stripHtml(row.remediation) },
      { label: "Impact", value: stripHtml(row.remediationImpact) },
      { label: "Portal", value: String(row.actionUrl ?? "") },
    ],
  },
];

const technologies = (row: ReviewRow) =>
  String(row.technologies ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
/** `microsoftSense` is Defender for Endpoint security settings management (devices not enrolled in Intune). */
const managedBy = (row: ReviewRow) =>
  technologies(row)
    .map((value) => (value === "microsoftSense" ? "Defender for Endpoint" : value === "mdm" ? "Intune (MDM)" : humanize(value)))
    .join(", ");
const policyType = (row: ReviewRow) => String(asRecord(row.templateReference).templateDisplayName ?? "");

const endpointPolicySections = (row: ReviewRow): ReviewSection[] => [
  {
    title: "Policy",
    fields: [
      { label: "Type", value: policyType(row) },
      { label: "Family", value: humanize(asRecord(row.templateReference).templateFamily) },
      { label: "Platform", value: humanize(row.platforms) },
      { label: "Managed by", value: managedBy(row) },
      { label: "Creation source", value: String(row.creationSource ?? "") },
      { label: "Assigned", value: row.isAssigned ? "Yes" : "No" },
      { label: "Scope tags", value: asList(row.roleScopeTagIds) },
      { label: "Modified", value: isoDate(row.lastModifiedDateTime) },
      { label: "Description", value: String(row.description ?? "") },
    ],
  },
];

const deviceSections = (row: ReviewRow): ReviewSection[] => [
  {
    title: "Device",
    fields: [
      { label: "Platform", value: [row.OSPlatform, row.OSVersion, row.OSBuild].filter(Boolean).join(" ") },
      { label: "Device type", value: String(row.DeviceType ?? "") },
      { label: "Device category", value: String(row.DeviceCategory ?? "") },
      { label: "Join type", value: String(row.JoinType ?? "") },
      { label: "Entra device id", value: String(row.AadDeviceId ?? "") },
      { label: "Device group", value: String(row.MachineGroup ?? "") },
      { label: "Public IP", value: String(row.PublicIP ?? "") },
    ],
  },
  {
    title: "Defender for Endpoint",
    fields: [
      { label: "Onboarding", value: String(row.OnboardingStatus ?? "") },
      { label: "Sensor health", value: String(row.SensorHealthState ?? "") },
      { label: "Exposure", value: String(row.ExposureLevel ?? "") },
      { label: "Last seen", value: String(row.LastSeen ?? "").slice(0, 16).replace("T", " ") },
    ],
  },
];

type DefenderPage = {
  path: string;
  kind: ReviewKind;
  eyebrow?: string;
  headline?: (rows: ReviewRow[]) => ReactNode;
  title: string;
  /** One item, for "New …". */
  noun?: string;
  description: string;
  note?: string;
  columns: ReviewColumn[];
  /** Read-only inspector sections; Defender for Office pages show the editor and details instead. */
  sections?: (row: ReviewRow) => ReviewSection[];
};

const PAGES: DefenderPage[] = [
  {
    path: "/defender/email/anti-phishing",
    noun: "anti-phishing policy",
    kind: "mdo:antiPhish",
    title: "Anti-phishing",
    description: "Anti-phishing policies with impersonation, spoof and mailbox intelligence settings.",
    columns: POLICY_COLUMNS,
  },
  {
    path: "/defender/email/anti-spam",
    noun: "anti-spam policy",
    kind: "mdo:antiSpam",
    title: "Anti-spam (inbound)",
    description: "Inbound spam filter policies and the actions taken on spam, phish and bulk mail.",
    columns: POLICY_COLUMNS,
  },
  {
    path: "/defender/email/outbound-spam",
    noun: "outbound spam policy",
    kind: "mdo:outboundSpam",
    title: "Anti-spam (outbound)",
    description: "Outbound spam policies: sending limits, auto-forwarding and notifications.",
    columns: POLICY_COLUMNS,
  },
  {
    path: "/defender/email/anti-malware",
    noun: "anti-malware policy",
    kind: "mdo:antiMalware",
    title: "Anti-malware",
    description: "Malware filter policies, the common attachments filter and notifications.",
    columns: POLICY_COLUMNS,
  },
  {
    path: "/defender/email/safe-links",
    noun: "Safe Links policy",
    kind: "mdo:safeLinks",
    title: "Safe Links",
    description: "Safe Links policies for email, Teams and Office apps.",
    note: MDO_PLAN_NOTE,
    columns: POLICY_COLUMNS,
  },
  {
    path: "/defender/email/safe-attachments",
    noun: "Safe Attachments policy",
    kind: "mdo:safeAttachments",
    title: "Safe Attachments",
    description: "Safe Attachments policies and what happens to detected attachments.",
    note: MDO_PLAN_NOTE,
    columns: POLICY_COLUMNS,
  },
  {
    path: "/defender/email/preset-policies",
    kind: "mdo:presetPolicies",
    title: "Preset security policies",
    description: "Standard and Strict preset protection rules, for Exchange Online Protection and Defender for Office 365.",
    note: `${EXCHANGE_NOTE} Preset policies are turned on in the Microsoft Defender portal (security.microsoft.com, Preset security policies). Axis can then change who they apply to and turn them on or off.`,
    columns: [
      { key: "layer", secondary: true, label: "Protection", value: (row) => String(row.ProtectionLayer ?? "") },
      { key: "status", label: "Status", value: status },
      { key: "priority", label: "Priority", value: priority },
      { key: "appliesTo", label: "Applies to", value: appliesTo },
    ],
  },
  {
    path: "/defender/email/global-settings",
    kind: "mdo:atpGlobal",
    title: "Global settings",
    description: "Tenant-wide Defender for Office 365 settings, such as Safe Attachments for SharePoint, OneDrive and Teams.",
    note: MDO_PLAN_NOTE,
    columns: [{ key: "modified", secondary: true, label: "Modified", value: modified }],
  },
  {
    path: "/defender/email/quarantine-policies",
    noun: "quarantine policy",
    kind: "mdo:quarantine",
    title: "Quarantine policies",
    description: "What users can do with quarantined messages, and notification settings.",
    columns: [{ key: "modified", secondary: true, label: "Modified", value: modified }],
  },
  {
    path: "/defender/email/allow-block-list",
    noun: "allow or block entry",
    kind: "mdo:allowBlock",
    title: "Tenant Allow/Block List",
    description: "Allowed and blocked senders, URLs and file hashes.",
    columns: [
      { key: "listType", label: "Type", value: (row) => humanize(row.ListType) },
      { key: "action", label: "Action", value: (row) => humanize(row.Action) },
      { key: "expires", secondary: true, label: "Expires", value: (row) => isoDate(row.ExpirationDate) || "Never" },
      { key: "modified", secondary: true, label: "Modified", value: modified },
    ],
  },
  {
    path: "/defender/email/dkim",
    noun: "DKIM signing domain",
    kind: "mdo:dkim",
    title: "DKIM",
    description: "DKIM signing per domain.",
    columns: [
      { key: "enabled", label: "Enabled", value: (row) => (row.Enabled ? "Yes" : "No") },
      { key: "status", label: "Status", value: (row) => humanize(row.Status) },
    ],
  },
  {
    path: "/defender/posture/secure-score",
    kind: "secureScoreControl",
    eyebrow: "Defender · Exposure",
    title: "Secure Score",
    description: "Every Secure Score recommendation with the points earned out of the maximum, and how to improve it.",
    note: "From Graph Secure Score (SecurityEvents.Read.All). Scores refresh once a day.",
    headline: secureScoreHeadline,
    columns: [
      { key: "points", label: "Points", value: points },
      { key: "category", secondary: true, label: "Category", value: (row) => String(row.controlCategory ?? "") },
      { key: "service", secondary: true, label: "Service", value: (row) => String(row.service ?? "") },
      { key: "impact", label: "User impact", value: (row) => String(row.userImpact ?? "") },
      { key: "cost", secondary: true, label: "Cost", value: (row) => String(row.implementationCost ?? "") },
    ],
    sections: secureScoreSections,
  },
  {
    path: "/defender/endpoints/devices",
    kind: "defenderDevice",
    eyebrow: "Defender · Endpoints",
    title: "Device inventory",
    description: "Devices Defender for Endpoint has seen in the last 30 days, with onboarding, sensor health and exposure.",
    note: "From advanced hunting (DeviceInfo). Needs ThreatHunting.Read.All and a Defender role that can run hunting queries.",
    columns: [
      { key: "platform", secondary: true, label: "Platform", value: (row) => String(row.OSPlatform ?? "") },
      { key: "onboarding", label: "Onboarding", value: (row) => String(row.OnboardingStatus ?? "") },
      { key: "sensor", label: "Sensor health", value: (row) => String(row.SensorHealthState ?? "") },
      { key: "exposure", label: "Exposure", value: (row) => String(row.ExposureLevel ?? "") },
      { key: "seen", secondary: true, label: "Last seen", value: (row) => isoDate(row.LastSeen) },
    ],
    sections: deviceSections,
  },
  {
    path: "/defender/endpoints/security-policies",
    kind: "endpointSecurityPolicy",
    eyebrow: "Defender · Endpoints",
    title: "Endpoint security policies",
    description: "Endpoint security policies from Intune and the Defender portal. Both are stored in Intune; Managed by and Creation source show where each one applies and came from.",
    note: "Defender for Endpoint in Managed by means the policy also reaches devices through security settings management, without Intune enrollment.",
    columns: [
      { key: "type", label: "Type", value: policyType },
      { key: "platform", secondary: true, label: "Platform", value: (row) => humanize(row.platforms) },
      { key: "managedBy", label: "Managed by", value: managedBy },
      { key: "source", secondary: true, label: "Creation source", value: (row) => String(row.creationSource ?? "") },
      { key: "assigned", label: "Assigned", value: (row) => (row.isAssigned ? "Yes" : "No") },
    ],
    sections: endpointPolicySections,
  },
];

export function DefenderWorkspace({ route, signedIn }: { route: { pathname: string; search: URLSearchParams }; signedIn: boolean }) {
  const { pathname, search } = route;
  if (pathname === "/defender" || pathname === "/defender/overview") return <DefenderOverview signedIn={signedIn} />;
  const page = PAGES.find((candidate) => candidate.path === pathname) ?? PAGES[0];
  const mdo = page.kind.startsWith("mdo:");
  const switchable = MDO_RULE_KINDS.has(page.kind) || page.kind === "mdo:presetPolicies";
  return (
    <ReviewWorkbench
      key={page.kind}
      kind={page.kind}
      eyebrow={page.eyebrow ?? "Defender · Email & collaboration"}
      title={page.title}
      description={page.description}
      note={page.note ?? EXCHANGE_NOTE}
      headline={page.headline}
      columns={page.columns}
      summary={(row) => (mdo ? <DefenderDetails kind={page.kind} row={row} /> : <ReviewSections sections={page.sections?.(row) ?? []} />)}
      headerActions={MDO_CREATE_KINDS.has(page.kind) ? (helpers) => <DefenderPageActions page={page} helpers={helpers} /> : undefined}
      bulkActions={switchable ? (rows, helpers) => <EnableActions kind={page.kind} rows={rows} helpers={helpers} /> : undefined}
      canDeleteRow={mdo ? (row) => mdoCanDelete(page.kind, row) : undefined}
      inspectorNote={mdo ? "" : undefined}
      titleOf={title}
      pathname={page.path}
      search={search}
      signedIn={signedIn}
    />
  );
}
