import { NavIcon, type IconName } from "./ui/NavIcon";
import { INTUNE_PLATFORM_LABELS, INTUNE_PLATFORM_SLUGS, matchesIntunePlatform, platformHref } from "../lib/platforms";
import type { TenantGlance } from "../types/glance";
import { auditActor, auditEventKey, scorePercent, STALE_DEVICE_DAYS } from "../types/glance";
import { navigate } from "../lib/route";
import { useDebugTools } from "../lib/debugTools";
import { healthTitle, healthValue, TenantHealthColumn, useTenantHealth } from "./TenantHealthPanel";
import {
  AttentionTable,
  count,
  OverviewHeader,
  pct,
  ShareCard,
  since,
  type Issue,
  type ShareRow,
} from "./overview/OverviewParts";

// Targets are fixed until Settings has them.
const COMPLIANCE_TARGET = 95;
const ENCRYPTION_TARGET = 95;
const STALE_LIMIT = 3;

/** `managedDeviceOwnerType` values, worded as the Intune portal shows them. */
const OWNERSHIP_LABELS: Record<string, string> = {
  company: "Corporate",
  personal: "Personal",
  unknown: "Unknown",
};

const DEVICES = "/intune/devices/all";
const AUDIT = "/intune/activity?source=intune";

function OverviewRow({ label, icon, value, note, href, tone, tip }: {
  label: string;
  icon: IconName;
  value: string | number | null;
  note: string;
  href: string;
  tone?: "bad" | "warn";
  tip?: string;
}) {
  return (
    <button type="button" className="axis-link overview-row" title={tip || note} onClick={() => navigate(href)}>
      <NavIcon name={icon} className={tone && value ? "is-" + tone : undefined} />
      <span><strong>{label}</strong><small>{note}</small></span>
      <strong className={tone && value ? "is-" + tone : undefined}>
        {typeof value === "number" ? count(value) : value ?? "—"}
      </strong>
    </button>
  );
}

function DevicePlatforms({ devices }: { devices: TenantGlance["devices"] }) {
  const { total, byOs } = devices;
  const platforms = INTUNE_PLATFORM_SLUGS.map((platform) => ({
    label: INTUNE_PLATFORM_LABELS[platform],
    href: platformHref(DEVICES, platform),
    devices: Object.entries(byOs).reduce((sum, [os, n]) => sum + (matchesIntunePlatform(os, platform) ? n : 0), 0),
  }));
  const other = total - platforms.reduce((sum, item) => sum + item.devices, 0);
  if (other > 0) platforms.push({ label: "Other", href: DEVICES, devices: other });
  let start = 0;
  const stops = platforms.map((row, i) => {
    const from = start;
    start += pct(row.devices, total);
    return `var(--platform-${i}) ${from}% ${start}%`;
  });

  return (
    <section className="ov-card" aria-label="Device platforms">
      <div className="ov-card-head">
        <h2>Device platforms</h2>
        <button type="button" className="ov-link" onClick={() => navigate(DEVICES)}>Inventory →</button>
      </div>
      {devices.complete && total > 0 ? (
        <div className="overview-platforms">
          <div aria-hidden="true" className="overview-ring" style={{ background: `conic-gradient(${stops.join(", ")})` }}>
            <span><strong>{count(total)}</strong>devices</span>
          </div>
          <div>
            {platforms.map((row, i) => (
              <button type="button" className="axis-link" key={row.label} onClick={() => navigate(row.href)}>
                <span style={{ background: `var(--platform-${i})` }} />
                {row.label}<strong>{count(row.devices)}</strong>
                <span className="ov-muted">{Math.round(pct(row.devices, total))}%</span>
              </button>
            ))}
          </div>
        </div>
      ) : <p className="ov-empty">{devices.complete ? "No managed devices" : "Inventory unavailable"}</p>}
    </section>
  );
}

export function TenantOverview({
  glance,
  loading,
  error,
  accountName,
  onRefresh,
}: {
  glance: TenantGlance | null;
  loading: boolean;
  error: string | null;
  accountName: string | null;
  onRefresh: () => void;
}) {
  const health = useTenantHealth(glance?.fetchedAt ?? "");
  const debugTools = useDebugTools();

  if (!glance && loading) {
    return <p className="muted">Loading tenant overview…</p>;
  }

  if (!glance) {
    return error ? <div role="alert" className="axis-alert axis-alert-warning">{error}
      <button className="axis-btn" onClick={onRefresh}>Retry</button></div>
      : <p className="muted">No tenant data available yet.</p>;
  }

  const { devices, compliance, failures, conflicts, drift } = glance;
  const total = devices.total;
  const complianceErrors = failures.complianceErrorDevices;
  const conflictsKnown = !error && !conflicts.warning;
  const stalePct = pct(devices.stale, total);
  const encryptionReported = devices.encryptionReported ?? 0;
  const encryptedPct = devices.complete && encryptionReported > 0 ? pct(devices.encrypted ?? 0, encryptionReported) : null;
  const rate = devices.complete && total > 0 ? pct(compliance.compliant, total) : null;
  const score = glance.secureScore;
  const percent = scorePercent(score);

  const deviceCount = (n: number) => devices.complete ? n : null;
  const inventoryCount = (...ids: string[]) => {
    let sum = 0;
    for (const id of ids) {
      const item = glance.inventory.find((row) => row.id === id);
      if (!item || item.error) return null;
      sum += item.count;
    }
    return sum;
  };
  const unavailable = "Inventory unavailable";
  const conflictsNote = conflictsKnown || conflicts.summaryCount > 0
    ? `${count(conflicts.summaryCount)} policies with conflicts · ${count(conflicts.devicesImpacted)} device reports`
    : "Conflict data incomplete";

  const issues: Issue[] = [
    ...health.inUse
      .filter((item) => item.status === "error" || item.status === "warning")
      .map<Issue>((item, index) => ({
        key: `health-${item.key}-${index}`,
        tone: item.status === "error" ? "bad" : "warn",
        item: healthTitle(item),
        area: "Tenant",
        count: null,
        since: healthValue(item),
        tip: item.detail,
        action: "Open connectors",
        href: "/intune/tenant-admin/connectors",
      })),
    ...conflicts.items.slice(0, 8).map<Issue>((item) => ({
      key: `conflict-${item.id}`,
      tone: "bad",
      item: item.label,
      detail: item.settingCount ? `${item.settingCount} setting${item.settingCount === 1 ? "" : "s"} in conflict` : "Device conflict",
      area: "Conflict",
      count: item.deviceCheckinsImpacted,
      tip: item.policyCount === 1 ? "1 policy" : `${item.policyCount} policies`,
      action: "Open policies",
      href: "/intune/policies/device-configuration",
    })),
    ...(devices.complete && complianceErrors > 0 ? [{
      key: "compliance-errors",
      tone: "bad" as const,
      item: "Device compliance",
      detail: "error state",
      area: "Devices",
      count: complianceErrors,
      action: "Open devices",
      href: "/intune/devices/all?attention=complianceError",
    }] : []),
    ...(devices.complete && compliance.noncompliant > 0 ? [{
      key: "noncompliant",
      tone: "warn" as const,
      item: "Noncompliant devices",
      detail: compliance.inGracePeriod > 0 ? `${count(compliance.inGracePeriod)} in grace` : undefined,
      area: "Compliance",
      count: compliance.noncompliant,
      action: "Open list",
      href: "/intune/devices/all?attention=noncompliant",
    }] : []),
    ...(devices.complete && stalePct > STALE_LIMIT ? [{
      key: "stale",
      tone: "warn" as const,
      item: "Stale devices",
      detail: `no check-in ${STALE_DEVICE_DAYS} d`,
      area: "Devices",
      count: devices.stale,
      action: "Review",
      href: "/intune/devices/all?attention=stale",
    }] : []),
    ...(encryptedPct != null && encryptedPct < ENCRYPTION_TARGET ? [{
      key: "encryption",
      tone: "warn" as const,
      item: "Unencrypted devices",
      area: "Devices",
      count: encryptionReported - (devices.encrypted ?? 0),
      action: "Review",
      href: "/intune/devices/all?attention=unencrypted",
    }] : []),
    ...(drift && drift.fail > 0 ? [{
      key: "drift",
      tone: "warn" as const,
      item: drift.baselineName,
      detail: `${drift.fail} setting${drift.fail === 1 ? "" : "s"} drifted`,
      area: "Drift",
      count: null,
      tip: drift.failingChecks.map((check) => check.title).join(" · ") || undefined,
      action: "Open packs",
      href: "/intune/packs",
    }] : []),
  ];

  const releases = devices.windowsReleases ?? [];
  const releaseRows: ShareRow[] = [
    ...releases.slice(0, 3),
    ...(releases.length > 3 ? [{ label: "Other", count: releases.slice(3).reduce((sum, row) => sum + row.count, 0) }] : []),
  ];
  const windowsTotal = releases.reduce((sum, row) => sum + row.count, 0);
  const complianceRows: ShareRow[] = [
    { label: "Compliant", count: compliance.compliant },
    { label: "Noncompliant", count: compliance.noncompliant, flag: true },
    { label: "Compliance errors", count: complianceErrors, flag: true },
    { label: "Grace period", count: compliance.inGracePeriod },
    { label: "Unknown", count: compliance.unknown },
  ].filter((row) => row.count > 0);
  const ownershipRows: ShareRow[] = Object.entries(devices.byOwnership ?? {})
    .map(([key, value]) => ({ label: OWNERSHIP_LABELS[key] ?? key, count: value }))
    .sort((a, b) => b.count - a.count);

  const enrolled = devices.enrolledLast30Days ?? [];
  const enrolledTotal = enrolled.reduce((sum, value) => sum + value, 0);
  const enrolledWeek = enrolled.slice(-7).reduce((sum, value) => sum + value, 0);
  const enrolledPeak = Math.max(1, ...enrolled);
  const dayLabel = (offset: number) =>
    new Date(Date.parse(glance.fetchedAt) - offset * 86_400_000).toLocaleDateString([], { day: "numeric", month: "short", timeZone: "UTC" });

  return (
    <div className="stack ov-page client-overview">
      <OverviewHeader
        description={[glance.organizationName, accountName].filter(Boolean).join(" · ") || "Intune"}
        fetchedAt={glance.fetchedAt}
        gaps={[...glance.permissionWarnings, ...glance.otherWarnings]}
        gapNoun={glance.permissionWarnings.length > 0 ? "permission gap" : "query issue"}
        loading={loading}
        onRefresh={onRefresh}
        actions={<button type="button" className="axis-btn axis-btn-primary" onClick={() => navigate(DEVICES)}>View devices →</button>}
      />

      {error ? <div className="axis-alert axis-alert-warning">Graph request failed. {error}</div> : null}
      {!devices.complete ? (
        <div className="axis-alert axis-alert-warning">Device inventory is incomplete. Fleet totals and health ratings are unavailable.</div>
      ) : null}

      <div className="client-overview-grid">
        <section className="ov-card" aria-label="Fleet status">
          <div className="ov-card-head"><h2>Fleet status</h2><span>Intune · {since(glance.fetchedAt)}</span></div>
          <OverviewRow label="Managed devices" icon="devices" value={deviceCount(total)} href={DEVICES}
            note={devices.complete ? `${count(devices.active)} checked in within ${STALE_DEVICE_DAYS} days` : unavailable} />
          <OverviewRow label="Compliant" icon="endpoint-security" href={DEVICES + "?attention=compliant"}
            value={rate == null ? null : rate.toFixed(1) + "%"} tone={rate != null && rate < COMPLIANCE_TARGET ? "warn" : undefined}
            note={devices.complete ? `${count(compliance.compliant)} of ${count(total)} · Target ${COMPLIANCE_TARGET}%` : unavailable}
            tip={devices.complete ? `${count(compliance.inGracePeriod)} in grace period · ${count(compliance.unknown)} unknown` : undefined} />
          <OverviewRow label="Encrypted" icon="lock" href={DEVICES}
            value={encryptedPct == null ? null : encryptedPct.toFixed(1) + "%"}
            tone={encryptedPct != null && encryptedPct < ENCRYPTION_TARGET ? "warn" : undefined}
            note={devices.complete ? `${count(devices.encrypted ?? 0)} of ${count(encryptionReported)} reporting · Target ${ENCRYPTION_TARGET}%` : unavailable} />
          <OverviewRow label="Secure Score" icon="reports" href="/defender/posture/secure-score"
            value={percent == null ? null : percent.toFixed(1) + "%"} tip={glance.secureScoreWarning ?? undefined}
            note={score ? `${score.currentScore} of ${score.maxScore} · Defender` : "Score unavailable"} />
        </section>

        <section className="ov-card" aria-label="Needs attention">
          <div className="ov-card-head">
            <h2>Needs attention</h2>
            <button type="button" className="ov-link" onClick={() => navigate(DEVICES + "?attention=attention")}>Review devices →</button>
          </div>
          <OverviewRow label="Noncompliant devices" icon="endpoint-security" href={DEVICES + "?attention=noncompliant"}
            value={deviceCount(compliance.noncompliant)} tone="bad" note="Policy requirements unmet" />
          <OverviewRow label="Compliance errors" icon="alert" href={DEVICES + "?attention=complianceError"}
            value={deviceCount(complianceErrors)} tone="bad" note="Error or failed evaluation" />
          <OverviewRow label="Unencrypted devices" icon="lock" href={DEVICES + "?attention=unencrypted"}
            value={deviceCount(encryptionReported - (devices.encrypted ?? 0))} tone="warn" note="Encryption reported off" />
          <OverviewRow label="Stale check-ins" icon="clock" href={DEVICES + "?attention=stale"}
            value={deviceCount(devices.stale)} tone="warn" note={`Over ${STALE_DEVICE_DAYS} days or never`}
            tip={devices.complete ? `${stalePct.toFixed(1)}% of fleet · Limit ${STALE_LIMIT}%` : undefined} />
        </section>

        <section className="ov-card" aria-label="Apps and policies">
          <div className="ov-card-head">
            <h2>Apps and policies</h2>
            <button type="button" className="ov-link" onClick={() => navigate("/intune/policies/browse")}>Browse settings →</button>
          </div>
          <OverviewRow label="Apps" icon="apps" href="/intune/apps/tenant" value={inventoryCount("Apps")}
            note={failures.appFailedDeviceCount == null ? "Edit apps, assignments and install status" : `${count(failures.appFailedDeviceCount)} devices with failed installs`} />
          <OverviewRow label="Settings Catalog" icon="settings-catalog" href="/intune/policies/settings-catalog"
            value={inventoryCount("SettingsCatalog")} note="Profiles and settings" />
          <OverviewRow label="Device Configuration" icon="sliders" href="/intune/policies/device-configuration"
            value={inventoryCount("DeviceConfiguration")} note={conflictsNote} tip={conflicts.warning || conflictsNote} />
          <OverviewRow label="Compliance" icon="endpoint-security" href="/intune/policies/compliance"
            value={inventoryCount("CompliancePolicies", "CompliancePoliciesV2")} note="Policies and assignments" />
        </section>

        <DevicePlatforms devices={devices} />

        {devices.complete && enrolled.length > 0 ? (
          <section className="ov-card" aria-label="Enrollments">
            <div className="ov-card-head">
              <h2>Enrollments</h2>
              <span>30 days</span>
              <span className="ov-card-head-end">
                <span className="ov-strong">{count(enrolledTotal)}</span> · {count(enrolledWeek)} in 7 days
              </span>
            </div>
            <div className="ov-enroll" role="img" aria-label={`Enrollments per day for the last 30 days, ${enrolledTotal} in total`}>
              {enrolled.map((value, index) => {
                const offset = enrolled.length - 1 - index;
                return (
                  <span
                    key={index}
                    className={offset === 0 ? "is-today" : undefined}
                    style={{ height: `${value === 0 ? 0 : Math.max(2, (value / enrolledPeak) * 100)}%` }}
                    title={`${dayLabel(offset)}: ${value} enrolled`}
                  />
                );
              })}
            </div>
            <div className="ov-row-line ov-axis">
              <span>{dayLabel(enrolled.length - 1)}</span>
              <span>{dayLabel(Math.floor(enrolled.length / 2))}</span>
              <span>{dayLabel(0)}</span>
            </div>
          </section>
        ) : (
          <section className="ov-card">
            <div className="ov-card-head"><h2>Enrollments</h2></div>
            <p className="ov-empty">Enrollment history unavailable</p>
          </section>
        )}

        <section className="ov-card" aria-label="Recent activity">
          <div className="ov-card-head">
            <h2>Recent activity</h2>
            <button type="button" className="ov-link" onClick={() => navigate(AUDIT)}>View log →</button>
          </div>
          {glance.recentActivity.length === 0 ? (
            <p className="ov-empty">{glance.recentActivityWarning || "No Intune audit events yet"}</p>
          ) : glance.recentActivity.slice(0, 4).map((event) => {
            const actor = auditActor(event);
            const failed = event.result && event.result.toLowerCase() !== "success";
            const target = event.targetResources.find(Boolean);
            const fields = event.changes?.map((change) => change.displayName).join(", ");
            const note = [target && event.activityDisplayName, fields, actor].filter(Boolean).join(" · ");
            return (
              <button type="button" key={event.id} className="axis-link overview-row overview-event"
                title={[target, note, event.result].filter(Boolean).join(" · ")}
                onClick={() => navigate(AUDIT + "&event=" + encodeURIComponent(auditEventKey(event)))}>
                <span className="overview-initials" aria-hidden="true">{actor.slice(0, 2).toUpperCase()}</span>
                <span><strong>{target || event.activityDisplayName}</strong><small>{note}</small></span>
                <time dateTime={event.activityDateTime} className={failed ? "is-bad" : "ov-muted"}>
                  {failed ? event.result : since(event.activityDateTime)}
                </time>
              </button>
            );
          })}
        </section>
      </div>

      <div className="ov-split">
        <AttentionTable title="Tenant issues" issues={issues} incomplete={!devices.complete || !conflictsKnown || !!failures.warning} />
        <TenantHealthColumn {...health} />
      </div>

      {devices.complete ? (
        <div className="ov-shares">
          <ShareCard title="Windows releases" base={`${count(windowsTotal)} devices`} rows={releaseRows} />
          <ShareCard title="Compliance" base={`${count(total)} devices`} rows={complianceRows} />
          <ShareCard title="Ownership" base={`${count(total)} devices`} rows={ownershipRows} />
        </div>
      ) : null}

      {debugTools ? (
      <details className="axis-panel ov-diagnostics">
        <summary>Graph inventory and token scopes</summary>
        {glance.tokenScopes.length > 0 ? (
          <p className="mono-code muted" style={{ margin: "0.5rem 0.75rem", wordBreak: "break-all" }}>
            {glance.tokenScopes.join(" · ")}
          </p>
        ) : null}
        <table className="axis-table">
          <thead style={{ background: "var(--axis-surface-2)" }}>
            <tr>
              <th>Object type</th>
              <th>Category</th>
              <th>Count</th>
              <th>Graph API</th>
            </tr>
          </thead>
          <tbody>
            {[...glance.inventory].sort((a, b) => b.count - a.count).map((item) => (
              <tr key={item.id}>
                <td style={{ fontWeight: 500 }}>
                  {item.title}
                  {item.error ? (
                    <span style={{ display: "block", marginTop: "0.125rem", fontSize: "0.6875rem", fontWeight: 400, color: "var(--axis-warning)" }}>
                      {item.permissionRelated ? "Permission denied" : "Query failed"}
                      {item.status ? ` · HTTP ${item.status}` : ""}
                      {item.code ? ` · ${item.code}` : ""}
                      {item.error ? ` — ${item.error}` : ""}
                    </span>
                  ) : null}
                </td>
                <td className="muted">{item.category}</td>
                <td>{item.count}</td>
                <td className="mono-code muted">{item.api}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      ) : null}
    </div>
  );
}
