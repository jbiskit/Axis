import { appNotifications, assignmentTime } from "../../lib/assignmentSummary";
import type { AppAssignmentSettings, AssignmentDraft } from "../../types/inventory";
import { BooleanToggle } from "./BooleanToggle";

const restartDefaults = {
  gracePeriodInMinutes: 1440,
  countdownDisplayBeforeRestartInMinutes: 15,
  restartNotificationSnoozeDurationInMinutes: 240,
};

export function appAssignmentError(settings?: AppAssignmentSettings) {
  const time = settings?.installTimeSettings;
  if (time?.startDateTime && time.deadlineDateTime &&
      Date.parse(time.startDateTime) > Date.parse(time.deadlineDateTime)) {
    return "The deadline cannot be earlier than availability.";
  }
  const restart = settings?.restartSettings;
  if (!restart) return null;
  const grace = restart.gracePeriodInMinutes;
  const countdown = restart.countdownDisplayBeforeRestartInMinutes;
  const snooze = restart.restartNotificationSnoozeDurationInMinutes ?? 0;
  if (!Number.isInteger(grace) || grace < 1 || grace > 20160) return "Enter a grace period of 1 to 20,160 minutes.";
  if (!Number.isInteger(countdown) || countdown < 0 || countdown > grace ||
      !Number.isInteger(snooze) || snooze < 0 || snooze > grace) {
    return "Countdown and snooze must be whole minutes between zero and the grace period.";
  }
  return null;
}

export function AppAssignmentFields({ row, appType, onChange }: {
  row: AssignmentDraft;
  appType: string;
  onChange: (settings: AppAssignmentSettings) => void;
}) {
  const settings = row.appSettings ?? {};
  const time = settings.installTimeSettings;
  const restart = settings.restartSettings;
  const notificationKey = appType === "windowsautoupdatecatalogapp" ? "notificationType" : "notifications";
  const notices = settings[notificationKey] ?? "showAll";
  const error = appAssignmentError(settings);
  const availability = appType === "win32lobapp" || appType === "win32catalogapp";
  const available = row.intent === "available";
  const deadline = !available && (row.intent === "required" || !!time?.deadlineDateTime);
  function dateField(key: "startDateTime" | "deadlineDateTime", label: string) {
    return (
      <label className="assignment-filter">
        <span>{label}</span>
        <input type="datetime-local" className="axis-input" value={assignmentTime(time?.[key])}
          onChange={(event) => {
            const value = event.target.value;
            const next = { ...(!available && { useLocalTime: false }), ...time, [key]: value ? value + ":00Z" : null };
            onChange({ ...settings, installTimeSettings: next.startDateTime || next.deadlineDateTime ? next : null });
          }} />
      </label>
    );
  }
  return (
    <>
      <label className="assignment-filter">
        <span>End user notifications</span>
        <select className="axis-input" value={notices}
          onChange={(event) => onChange({ ...settings, [notificationKey]: event.target.value })}>
          {!appNotifications[notices] && <option value={notices}>{notices}</option>}
          {Object.entries(appNotifications).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      {appType !== "windowsautoupdatecatalogapp" && <>
        {(availability || deadline) && <>
          {availability && dateField("startDateTime", "Availability")}
          {deadline && dateField("deadlineDateTime", row.intent === "uninstall" ? "Uninstall deadline" : "Installation deadline")}
          <div className="assignment-filter-row">
            <label className="axis-check">
              <BooleanToggle checked={!available && !!time?.useLocalTime} disabled={available} ariaLabel="Device time zone"
                onChange={(useLocalTime) => onChange({ ...settings, installTimeSettings: { ...time, useLocalTime } })} />
              Device time zone
            </label>
            <span className="muted">
              {available ? "Intune requires UTC for Available assignments." : time?.useLocalTime ? "Each device uses its local time." : "Times are in UTC."}
              {" "}Leave dates blank for as soon as possible.
            </span>
          </div>
        </>}
        <label className="axis-check">
          <BooleanToggle checked={!!restart} ariaLabel="Restart grace period"
            onChange={(enabled) => onChange({ ...settings, restartSettings: enabled ? restartDefaults : null })} />
          Restart grace period
        </label>
        {restart && <>
          {([
            ["gracePeriodInMinutes", "Grace period"],
            ["countdownDisplayBeforeRestartInMinutes", "Restart countdown"],
            ["restartNotificationSnoozeDurationInMinutes", "Snooze duration (0 disables snooze)"],
          ] as const).map(([key, label]) => (
            <label key={key} className="assignment-filter">
              <span>{label} · minutes</span>
              <input type="number" className="axis-input" min={key === "gracePeriodInMinutes" ? 1 : 0}
                max={key === "gracePeriodInMinutes" ? 20160 : restart.gracePeriodInMinutes}
                value={restart[key] ?? 0}
                onChange={(event) => onChange({ ...settings, restartSettings: { ...restart, [key]: Number(event.target.value) } })} />
            </label>
          ))}
          <span className="muted">Applies when the app allows a forced restart or a hard reboot from a return code.</span>
        </>}
      </>}
      {error && <div role="alert" className="axis-alert axis-alert-danger">{error}</div>}
    </>
  );
}
