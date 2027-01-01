import { summarizeRemediationSchedule } from "./remediationSchedule";
import type { AssignmentDraft, AssignmentIntent } from "../types/inventory";

const NULL_ASSIGNMENT_FILTER_ID = "00000000-0000-0000-0000-000000000000";

export function fromPolicySet(row: Record<string, unknown>): boolean {
  return String(row.source ?? "").toLowerCase() === "policysets";
}

export function graphHasAllDevicesTarget(assignments: Record<string, unknown>[]): boolean {
  return assignments.some((row) => {
    const target = row.target as Record<string, unknown> | undefined;
    const odata = typeof target?.["@odata.type"] === "string" ? target["@odata.type"] : "";
    return odata.includes("allDevicesAssignmentTarget");
  });
}

export function graphHasAllUsersTarget(assignments: Record<string, unknown>[]): boolean {
  return assignments.some((row) => {
    const target = row.target as Record<string, unknown> | undefined;
    const odata = typeof target?.["@odata.type"] === "string" ? target["@odata.type"] : "";
    return odata.includes("allLicensedUsersAssignmentTarget");
  });
}

export function isRealAssignmentFilterId(value: string | null | undefined): boolean {
  if (!value) return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  return trimmed.toLowerCase() !== NULL_ASSIGNMENT_FILTER_ID;
}

export function hasAssignmentFilter(draft: AssignmentDraft): boolean {
  return (
    draft.targetKind !== "exclusionGroup" &&
    isRealAssignmentFilterId(draft.filterId)
  );
}

export function assignmentTargetLabel(draft: AssignmentDraft): string {
  switch (draft.targetKind) {
    case "allUsers":
      return "All users";
    case "allDevices":
      return "All devices";
    case "exclusionGroup":
      return `Exclude · ${draft.groupName || draft.groupId || "group"}`;
    case "group":
      return `Include · ${draft.groupName || draft.groupId || "group"}`;
    default:
      return draft.groupName || draft.groupId || "Group";
  }
}

export function assignmentFilterLabel(draft: AssignmentDraft): string | null {
  if (!hasAssignmentFilter(draft)) return null;
  const mode = draft.filterMode === "exclude" ? "exclude filter" : "include filter";
  return `${mode} ${draft.filterName ?? draft.filterId}`;
}

export const appNotifications: Record<string, string> = {
  showAll: "Show all toast notifications",
  showReboot: "Show toast notifications for computer restarts",
  hideAll: "Hide all toast notifications",
};

export function assignmentTime(value?: string | null): string {
  if (!value || !Number.isFinite(Date.parse(value))) return "";
  return new Date(value).toISOString().slice(0, 16);
}

export function summarizeAssignmentDraft(
  draft: AssignmentDraft,
  options?: {
    supportsIntent?: boolean;
    supportsSchedule?: boolean;
    objectOdataType?: string | null;
  },
): string {
  const filter = assignmentFilterLabel(draft);
  const intent =
    options?.supportsIntent && draft.intent
      ? `${draft.intent[0]?.toUpperCase()}${draft.intent.slice(1)}: `
      : "";
  const label = `${intent}${assignmentTargetLabel(draft)}`;
  const schedule =
    options?.supportsSchedule && draft.targetKind !== "exclusionGroup"
      ? summarizeRemediationSchedule(draft.runSchedule, draft.runRemediationScript)
      : null;
  const base = filter ? `${label} (${filter})` : label;
  const app = draft.appSettings ?? {};
  const type = (options?.objectOdataType || app["@odata.type"] || "").toLowerCase();
  const win32 = type.includes("win32lobapp") || type.includes("win32catalogapp");
  const store = type.includes("wingetapp");
  if ((!win32 && !store && !type.includes("windowsautoupdatecatalogapp")) ||
      draft.targetKind === "exclusionGroup" || !options?.supportsIntent) {
    return schedule ? `${base} · ${schedule}` : base;
  }
  const notices = app.notifications ?? app.notificationType ?? "showAll";
  if (!win32 && !store) return `${base} · ${appNotifications[notices] ?? notices}`;
  const time = app.installTimeSettings;
  const restart = app.restartSettings;
  const when = (value?: string | null) => value
    ? `${assignmentTime(value).replace("T", " ")} ${draft.intent !== "available" && time?.useLocalTime ? "device local" : "UTC"}`
    : "as soon as possible";
  return [
    base,
    notices && (appNotifications[notices] ?? notices),
    (time?.startDateTime || win32) && `Available ${when(time?.startDateTime)}`,
    draft.intent !== "available" && (time?.deadlineDateTime || draft.intent === "required") && `Deadline ${when(time?.deadlineDateTime)}`,
    restart
      ? `Restart grace ${restart.gracePeriodInMinutes} min, countdown ${restart.countdownDisplayBeforeRestartInMinutes} min, snooze ${restart.restartNotificationSnoozeDurationInMinutes || 0} min`
      : "Restart grace disabled",
  ].filter(Boolean).join(" · ");
}

export function intentLabel(intent: AssignmentIntent): string {
  return `${intent[0]?.toUpperCase()}${intent.slice(1)}`;
}

/** Graph-relevant assignment identity, ignoring display-only names/membership. */
export function assignmentFingerprint(drafts: AssignmentDraft[]): string {
  return drafts
    .map((draft) => {
      const filterId = draft.filterId ?? "";
      const filterMode = filterId ? (draft.filterMode ?? "include") : "";
      const schedule = draft.runSchedule;
      return [
        draft.targetKind,
        draft.groupId ?? "",
        draft.intent ?? "",
        JSON.stringify(draft.appSettings ?? null),
        filterId,
        filterMode,
        draft.runRemediationScript ?? "",
        schedule?.kind ?? "",
        schedule?.interval ?? "",
        schedule?.time ?? "",
        schedule?.useUtc ?? "",
        schedule?.date ?? "",
      ].join("\0");
    })
    .sort()
    .join("\n");
}
