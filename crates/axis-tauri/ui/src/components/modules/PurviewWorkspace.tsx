import { useState } from "react";
import { PURVIEW_KINDS, PURVIEW_SWITCH_KINDS } from "../../lib/defender/mdoCatalog";
import { WriteActionButton } from "../../lib/readOnly";
import type { ReviewKind } from "../../lib/tauri";
import { DefenderImportDialog } from "./DefenderCreateDialog";
import { DefenderDetails, EnableActions } from "./DefenderWorkspace";
import { PurviewCreateDialog } from "./PurviewCreateDialog";
import {
  asList,
  asRecord,
  humanize,
  isoDate,
  ReviewSections,
  ReviewWorkbench,
  type ReviewColumn,
  type ReviewHelpers,
  type ReviewRow,
  type ReviewSection,
} from "./ReviewWorkbench";
import { PurviewOverview } from "./PurviewOverview";

const COMPLIANCE_NOTE =
  "Read and changed through Security & Compliance PowerShell (not Graph). Needs Axis signed in with your own app registration, consented for Office 365 Exchange Online, and a Purview role that can manage these policies.";

// Sensitivity labels come from Security & Compliance Get-Label (every label, with parent label groups).

const labelTitle = (row: ReviewRow) => String(row.DisplayName ?? row.Name ?? row.id ?? "Untitled");
const labelParent = (row: ReviewRow) => (typeof row.ParentId === "string" && row.ParentId ? row.ParentId : null);
const labelActions = (row: ReviewRow) => (Array.isArray(row.LabelActions) ? row.LabelActions.map(asRecord) : []);
const labelKind = (row: ReviewRow) => (row.IsLabelGroup ? "Label group" : row.IsParent ? "Parent label" : "Label");
const labelScope = (row: ReviewRow) => asList(row.ContentType).join(", ");
/** Action types are cmdlet tokens ("encrypt", "applycontentmarking"); no published copy exists. */
const protectionSummary = (row: ReviewRow) => labelActions(row).map((action) => humanize(action.Type)).join(", ");

function settingValue(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}

function labelSections(row: ReviewRow): ReviewSection[] {
  const settings = asRecord(row.Settings);
  return [
    {
      title: "Label",
      fields: [
        { label: "Display name", value: String(row.DisplayName ?? "") },
        { label: "Kind", value: labelKind(row) },
        { label: "Parent", value: String(row.ParentLabelDisplayName ?? "") },
        { label: "Priority", value: row.Priority != null ? String(row.Priority) : "" },
        { label: "Status", value: row.Disabled ? "Off" : "On" },
        { label: "Colour", value: String(settings.color ?? "") },
        { label: "Tooltip", value: String(row.Tooltip ?? "") },
        { label: "Admin description", value: String(row.Comment ?? "") },
      ],
    },
    {
      title: "Scope",
      fields: [
        { label: "Applies to", value: labelScope(row) },
        { label: "Workloads", value: String(row.Workload ?? "") },
        { label: "Mode", value: String(row.Mode ?? "") },
      ],
    },
    {
      title: "Protection",
      fields: labelActions(row).length ? undefined : [{ label: "Actions", value: "" }],
      groups: labelActions(row).map((action) => ({
        label: humanize(action.Type) + (action.SubType ? ` (${humanize(action.SubType)})` : ""),
        fields: Object.entries(asRecord(action.Settings)).map(([key, value]) => ({
          label: humanize(key),
          value: settingValue(value),
        })),
      })),
    },
    {
      title: "History",
      fields: [
        { label: "Created", value: [isoDate(row.WhenCreatedUTC), String(row.CreatedBy ?? "")].filter(Boolean).join(" by ") },
        { label: "Modified", value: [isoDate(row.WhenChangedUTC), String(row.LastModifiedBy ?? "")].filter(Boolean).join(" by ") },
      ],
    },
  ];
}

function retainFor(row: ReviewRow): string {
  const duration = asRecord(row.retentionDuration);
  if (String(duration["@odata.type"] ?? "").endsWith("Forever")) return "Forever";
  return duration.days != null ? `${duration.days} days` : "";
}

const yesNo = (value: unknown) => (value ? "Yes" : "No");
const byName = (value: unknown) => String(asRecord(asRecord(value).user).displayName ?? "");

function retentionSections(row: ReviewRow): ReviewSection[] {
  return [
    {
      title: "Retention",
      fields: [
        { label: "Retain for", value: retainFor(row) },
        { label: "Starts", value: humanize(row.retentionTrigger) },
        { label: "During retention", value: humanize(row.behaviorDuringRetentionPeriod) },
        { label: "After retention", value: humanize(row.actionAfterRetentionPeriod) },
        { label: "Label applied afterwards", value: String(row.labelToBeApplied ?? "") },
        { label: "Record behavior", value: humanize(row.defaultRecordBehavior) },
      ],
    },
    {
      title: "Descriptions",
      fields: [
        { label: "For admins", value: String(row.descriptionForAdmins ?? "") },
        { label: "For users", value: String(row.descriptionForUsers ?? "") },
      ],
    },
    {
      title: "Label",
      fields: [
        { label: "In use", value: yesNo(row.isInUse) },
        { label: "Created", value: [isoDate(row.createdDateTime), byName(row.createdBy)].filter(Boolean).join(" by ") },
        { label: "Modified", value: [isoDate(row.lastModifiedDateTime), byName(row.lastModifiedBy)].filter(Boolean).join(" by ") },
      ],
    },
  ];
}

const modified = (row: ReviewRow) => isoDate(row.WhenChangedUTC ?? row.WhenChanged);
/** Learn's names for the DLP Mode values. */
const MODES: Record<string, string> = {
  Enable: "On",
  Disable: "Off",
  TestWithNotifications: "Test with policy tips",
  TestWithoutNotifications: "Test",
};
const mode = (row: ReviewRow) => MODES[String(row.Mode ?? "")] ?? humanize(row.Mode);
/** Learn: policies DSPM for AI creates are named "DSPM for AI - …". */
const dspm = (row: ReviewRow) => (String(row.Name ?? "").startsWith("DSPM for AI") ? "DSPM for AI" : "");
const distribution = (row: ReviewRow) => humanize(row.DistributionStatus);
const WORKLOADS: Array<[string, string]> = [
  ["ExchangeLocation", "Exchange"],
  ["SharePointLocation", "SharePoint"],
  ["OneDriveLocation", "OneDrive"],
  ["TeamsLocation", "Teams"],
  ["EndpointDlpLocation", "Devices"],
  ["OnPremisesScannerDlpLocation", "On-premises"],
  ["PowerBIDlpLocation", "Power BI"],
  ["ThirdPartyAppDlpLocation", "Cloud apps"],
];
const workloads = (row: ReviewRow) =>
  WORKLOADS.filter(([key]) => asList(row[key]).length)
    .map(([, name]) => name)
    .join(", ");
const published = (row: ReviewRow) => {
  const people = [...asList(row.ExchangeLocation), ...asList(row.ModernGroupLocation)];
  return people.some((entry) => entry.toLowerCase() === "all") ? "Everyone" : people.length ? `${people.length}` : "";
};

const LABEL_COLUMNS: ReviewColumn[] = [
  { key: "priority", label: "Priority", value: (row) => (row.Priority != null ? String(row.Priority) : "") },
  { key: "kind", secondary: true, label: "Kind", value: labelKind },
  { key: "scope", label: "Applies to", value: labelScope },
  { key: "protection", label: "Protection", value: protectionSummary },
  { key: "status", label: "Status", value: (row) => (row.Disabled ? "Off" : "On") },
  { key: "modified", secondary: true, label: "Modified", value: (row) => isoDate(row.WhenChangedUTC) },
];

const RETENTION_COLUMNS: ReviewColumn[] = [
  { key: "duration", label: "Retain for", value: retainFor },
  { key: "trigger", label: "Starts", value: (row) => humanize(row.retentionTrigger) },
  { key: "behavior", secondary: true, label: "During retention", value: (row) => humanize(row.behaviorDuringRetentionPeriod) },
  { key: "action", label: "After retention", value: (row) => humanize(row.actionAfterRetentionPeriod) },
  { key: "inUse", secondary: true, label: "In use", value: (row) => (row.isInUse ? "Yes" : "No") },
  { key: "modified", secondary: true, label: "Modified", value: (row) => isoDate(row.lastModifiedDateTime ?? row.createdDateTime) },
];

type PurviewPage = {
  path: string;
  kind: ReviewKind;
  eyebrow: string;
  title: string;
  /** One item, for "New …". */
  noun?: string;
  description: string;
  note?: string;
  columns: ReviewColumn[];
  /** Read-only inspector sections; editable kinds show the editor and the remaining details instead. */
  sections?: (row: ReviewRow) => ReviewSection[];
  titleOf?: (row: ReviewRow) => string;
  parentOf?: (row: ReviewRow) => string | null;
  defaultSort?: string;
};

const PAGES: PurviewPage[] = [
  {
    path: "/purview/dlp/policies",
    kind: "purview:dlp",
    noun: "DLP policy",
    eyebrow: "Purview · Data loss prevention",
    title: "DLP policies",
    description: "Data loss prevention policies with their locations and rules: what they look for and what they do.",
    columns: [
      { key: "status", label: "Status", value: mode },
      { key: "priority", label: "Priority", value: (row) => (row.Priority != null ? String(row.Priority) : "") },
      { key: "rules", label: "Rules", value: (row) => String(Array.isArray(row.rules) ? row.rules.length : 0) },
      { key: "locations", label: "Locations", value: workloads },
      { key: "dspm", secondary: true, label: "Created by", value: dspm },
      { key: "distribution", secondary: true, label: "Distribution", value: distribution },
      { key: "modified", secondary: true, label: "Modified", value: modified },
    ],
    defaultSort: "priority",
  },
  {
    path: "/purview/information-protection/sensitivity-labels",
    kind: "purview:label",
    noun: "sensitivity label",
    eyebrow: "Purview · Information Protection",
    title: "Sensitivity labels",
    description: "Every sensitivity label and label group, with priority, scope and protection settings.",
    columns: LABEL_COLUMNS,
    sections: labelSections,
    titleOf: labelTitle,
    parentOf: labelParent,
    defaultSort: "priority",
  },
  {
    path: "/purview/information-protection/label-policies",
    kind: "purview:labelPolicy",
    noun: "label policy",
    eyebrow: "Purview · Information Protection",
    title: "Label policies",
    description: "Which sensitivity labels are published to whom, with the policy settings for Office apps.",
    columns: [
      { key: "labels", label: "Labels", value: (row) => String(asList(row.Labels).length) },
      { key: "published", label: "Published to", value: published },
      { key: "distribution", secondary: true, label: "Distribution", value: distribution },
      { key: "modified", secondary: true, label: "Modified", value: modified },
    ],
  },
  {
    path: "/purview/data-lifecycle/adaptive-scopes",
    kind: "purview:adaptiveScope",
    noun: "adaptive scope",
    eyebrow: "Purview · Data lifecycle",
    title: "Adaptive scopes",
    description: "Users, groups or sites chosen by a query on their attributes. DLP, label and insider risk policies can use them.",
    columns: [
      { key: "type", label: "Covers", value: (row) => humanize(row.LocationType) },
      { key: "query", label: "Query", value: (row) => String(row.RawQuery ?? "") || (row.FilterConditions ? "Filter conditions" : "") },
      { key: "modified", secondary: true, label: "Modified", value: modified },
    ],
  },
  {
    path: "/purview/insider-risk/policies",
    kind: "purview:insiderRisk",
    noun: "insider risk policy copy",
    eyebrow: "Purview · Insider risk management",
    title: "Insider risk policies",
    description: "Insider risk policies with their template. Copy, export, import, turn on or off and delete them here.",
    note: `${COMPLIANCE_NOTE} Microsoft hasn't published a reference for these cmdlets, so settings are changed in the Purview portal.`,
    columns: [
      { key: "template", label: "Template", value: (row) => humanize(row.InsiderRiskScenario) },
      { key: "status", label: "Status", value: (row) => (row.Enabled === false ? "Off" : "On") },
      { key: "dspm", secondary: true, label: "Created by", value: dspm },
      { key: "modified", secondary: true, label: "Modified", value: modified },
    ],
  },
  {
    path: "/purview/dspm/collection-policies",
    kind: "purview:collection",
    noun: "collection policy",
    eyebrow: "Purview · DSPM",
    title: "Collection policies",
    description: "What DSPM collects from AI apps and browsers: activities, sensitive information types and file types, per location.",
    note: `${COMPLIANCE_NOTE} Collection policies use preview cmdlets (Learn).`,
    columns: [
      { key: "status", label: "Status", value: mode },
      { key: "dspm", secondary: true, label: "Created by", value: dspm },
      { key: "modified", secondary: true, label: "Modified", value: modified },
    ],
  },
  {
    path: "/purview/data-lifecycle/retention-labels",
    kind: "retentionLabel",
    eyebrow: "Purview · Data lifecycle",
    title: "Retention labels",
    description: "Every retention label with how long it keeps content and what happens afterwards.",
    note: "Read from Graph. Retention policies and label publishing need a Security & Compliance search-only session that Axis can't open, so they're changed in the Purview portal.",
    columns: RETENTION_COLUMNS,
    sections: retentionSections,
  },
];

/** New and Import in the page header. */
function PurviewPageActions({ page, helpers }: { page: PurviewPage; helpers: ReviewHelpers }) {
  const [open, setOpen] = useState<"create" | "import" | null>(null);
  const close = () => setOpen(null);
  return (
    <>
      <WriteActionButton type="button" className="axis-btn" onClick={() => setOpen("import")}>
        Import JSON
      </WriteActionButton>
      <WriteActionButton type="button" className="axis-btn axis-btn-primary" onClick={() => setOpen("create")}>
        {page.kind === "purview:insiderRisk" ? "Copy" : "New"}
      </WriteActionButton>
      {open === "create" ? <PurviewCreateDialog kind={page.kind} title={`New ${page.noun ?? "item"}`} helpers={helpers} onClose={close} /> : null}
      {open === "import" ? <DefenderImportDialog kind={page.kind} title={`Import into ${page.title}`} helpers={helpers} onClose={close} /> : null}
    </>
  );
}

export function PurviewWorkspace({ route, signedIn }: { route: { pathname: string; search: URLSearchParams }; signedIn: boolean }) {
  const { pathname, search } = route;
  const page = PAGES.find((candidate) => candidate.path === pathname);
  if (!page) return <PurviewOverview signedIn={signedIn} />;
  const writable = PURVIEW_KINDS.has(page.kind);
  return (
    <ReviewWorkbench
      key={page.kind}
      kind={page.kind}
      eyebrow={page.eyebrow}
      title={page.title}
      description={page.description}
      note={page.note ?? (writable ? COMPLIANCE_NOTE : undefined)}
      columns={page.columns}
      summary={(row) =>
        page.sections ? <ReviewSections sections={page.sections(row)} /> : <DefenderDetails kind={page.kind} row={row} />
      }
      headerActions={writable ? (helpers) => <PurviewPageActions page={page} helpers={helpers} /> : undefined}
      bulkActions={PURVIEW_SWITCH_KINDS.has(page.kind) ? (rows, helpers) => <EnableActions kind={page.kind} rows={rows} helpers={helpers} /> : undefined}
      canDeleteRow={writable ? () => true : undefined}
      inspectorNote={writable ? "" : undefined}
      titleOf={page.titleOf ?? ((row) => String(row.DisplayName ?? row.Name ?? row.id ?? "Untitled"))}
      parentOf={page.parentOf}
      defaultSort={page.defaultSort}
      pathname={page.path}
      search={search}
      signedIn={signedIn}
    />
  );
}
