import { reportSources, sourcesFor, type Category } from "./reportCatalog";
import { capacityBasis, elapsedDays, recentUsage, reportRowKey, size, type UsageRow as Csv, type WorkloadEvidence, type PolicyExclusions } from "./reportEvidence";
import { comparePriority, findingAction, type ReportAction } from "./reportActions";
import { workloadFindings } from "./workloadFindings";

export { capacityBasis } from "./reportEvidence";
export { categories, reportSources, type Category } from "./reportCatalog";
type Plan = { servicePlanId: string; servicePlanName: string; name?: string; provisioningStatus: string; appliesTo: string };
export type Product = {
  skuId: string; skuPartNumber: string; name?: string; appliesTo: string; capabilityStatus: string;
  prepaidUnits?: { enabled: number }; consumedUnits: number; servicePlans: Plan[];
};
type Account = {
  id: string; userPrincipalName: string; displayName: string; department?: string; accountEnabled?: boolean;
  onPremisesSyncEnabled?: boolean; assignedLicenses?: { skuId: string; disabledPlans: string[] }[];
  licenseAssignmentStates?: { assignedByGroup?: string; skuId: string; state: string; error?: string; lastUpdatedDateTime?: string }[];
};
type Instance = { id: string; principalId: string; roleDefinitionId: string; memberType: string; assignmentType: string;
  startDateTime?: string; endDateTime?: string; directoryScopeId?: string; appScopeId?: string };
export type ReportData = WorkloadEvidence & {
  warnings?: Record<string, string>;
  mailboxWarning?: string;
  client: string | null;
  at: string; errors: Record<string, string>; users?: Account[]; products?: Product[];
  activity?: Csv[]; apps?: Csv[]; mailboxes?: Csv[]; instances?: Instance[];
  roles?: { id: string; displayName: string; isPrivileged?: boolean; isBuiltIn?: boolean }[];
};
export type ReportSource = Exclude<keyof ReportData, "at" | "client" | "errors" | "warnings" | "mailboxWarning">;
export type ReportRun = ({ data: ReportData; records?: Finding[] } | { error: string; previousAt?: string }) & { runId?: string };
export type ReportRuns = Record<string, Partial<Record<Category, ReportRun>>>;
export type Customer = { id: string; name: string };
export type Finding = {
  key: string; tenant: Customer; subject: string; status: string; attention: boolean; verify?: boolean; href?: string;
  fields: Record<string, string>; extra: Record<string, string>; percent?: number;
  action?: ReportAction;
  inventoryOnly?: boolean;
  gap?: string;
  policy?: PolicyExclusions;
  plans?: Map<string, string>;
  excluded?: string[];
};
export type Prices = Record<string, string>;

export function reportReadFailure(category: Category, data: ReportData | { error: string }) {
  return "error" in data ? data.error || "Report unavailable" : reportSources[category].required
    .filter(source => data.errors[source] || !Array.isArray(data[source]))
    .map(source => data.errors[source] || source + " unavailable").join(" · ");
}

// A batch may contain other reports and optional sources. Retain just this check's evidence.
export function recordReports(previous: ReportRuns, tenant: Customer, names: Category[], data: ReportData | { error: string }, runId?: string) {
  const { id } = tenant;
  const reports = { ...previous[id] };
  for (const category of names) {
    const last = reports[category];
    const previousAt = last && ("error" in last ? last.previousAt : last.data.at);
    const failure = reportReadFailure(category, data);
    if (failure || "error" in data) {
      reports[category] = { error: failure || "Report unavailable", previousAt, runId };
      continue;
    }
    const scoped: ReportData = { client: data.client, at: data.at, errors: {}, warnings: {} };
    for (const key of sourcesFor([category])) {
      if (Array.isArray(data[key])) Object.assign(scoped, { [key]: data[key] });
      if (data.errors[key]) scoped.errors[key] = data.errors[key];
      if (data.warnings?.[key]) scoped.warnings![key] = data.warnings[key];
    }
    if (category === "Mailbox capacity") scoped.mailboxWarning = data.mailboxWarning;
    // Only price-dependent findings change between reads.
    const records = reportSources[category].costField ? undefined : analyse(tenant, scoped, category, {}, {}, false);
    reports[category] = { data: scoped, records, runId };
  }
  return { ...previous, [id]: reports };
}

export function tenantCsv(rows: unknown[][]) {
  return "\uFEFF" + rows.map(line =>
    line.map(cell => {
      const text = String(cell ?? "");
      return '"' + (/^\s*[=+@-]/.test(text) ? "'" : "") + text.replaceAll('"', '""') + '"';
    }).join(",")).join("\r\n");
}

export const productName = (p: Product) => p.name || p.skuPartNumber || p.skuId;
const truth = (text?: string) => /^(true|yes|1)$/i.test(text?.trim() ?? "");
const bytes = (s?: string) => s?.trim() && Number.isFinite(Number(s)) && Number(s) >= 0 ? Number(s) : null;
function usageIndex(rows?: Csv[]) {
  const index = new Map<string, Csv | undefined>();
  for (const row of rows ?? []) {
    const key = row["User Principal Name"]?.trim().toLowerCase();
    if (key?.includes("@")) index.set(key, index.has(key) ? undefined : row);
  }
  return index;
}
const cost = (p: Product, prices: Prices) => {
  const raw = prices[p.skuId]?.trim();
  const cents = Math.round(Number(raw) * 100);
  return raw && Number.isSafeInteger(cents) && Number(raw) >= 0 && Number((cents / 100).toFixed(2)) === Number(raw) ? cents : null;
};
const money = (cents: number | null) => cents === null ? "Unpriced" : (cents / 100).toFixed(2);

export function costSummary(rows: Finding[], field?: string) {
  if (!field) return "";
  const currency = rows[0]?.extra.Currency;
  let cents = 0, priced = 0, missing = 0;
  for (const row of rows) {
    if (row.inventoryOnly) continue;
    const amount = row.fields[field];
    if (field === "Saving / mo" && row.verify && row.status !== "Price needed") continue;
    if (amount === "Unpriced" || field === "Saving / mo" && row.extra["Current monthly"] === "Unpriced") {
      missing++;
    } else if (amount && Number.isFinite(Number(amount))) {
      cents += Math.round(Number(amount) * 100);
      priced++;
    } else if (field === "Saving / mo" && row.extra["Current monthly"] != null) {
      priced++;
    }
  }
  if (!priced) return missing ? missing + " unpriced" : "";
  if (!Number.isSafeInteger(cents * 12)) return "Check seat prices";
  return (currency ? currency + " " : "") + money(cents) + " monthly · " + money(cents * 12) + " annualised · " +
    priced + " priced" + (missing ? " · " + missing + " unpriced" : "") + (currency ? "" : " · Currency unspecified");
}

function usageEvidence(at: string, activity?: Csv, apps?: Csv) {
  const history = Object.entries(activity ?? {}).filter(([name, date]) => name.endsWith(" Last Activity Date") && date);
  const last = history.map(([, date]) => date).sort().pop();
  const platforms = ["Windows", "Mac", "Mobile", "Web"].filter(k => truth(apps?.[k]));
  const workloads = history.filter(([, date]) => {
    const days = (Date.parse(activity?.["Report Refresh Date"] ?? "") - Date.parse(date)) / 86400000;
    return days >= 0 && days < 90;
  }).map(([k]) => k.replace(" Last Activity Date", ""));
  return {
    "Active services (90d)": recentUsage(activity, at) ? workloads.join(", ") || (last ? "None observed" : "Unknown") : "Unknown",
    "Apps (90d)": recentUsage(apps, at) ? platforms.join(", ") || (["Windows", "Mac", "Mobile", "Web"].every(k =>
      /^(no|false|0)$/i.test(apps?.[k] ?? "")) ? "None observed" : "Unknown") : "Unknown",
    "Latest service activity": last || "Unknown",
    "Activity evidence": history.map(([k, v]) => k.replace(" Last Activity Date", "") + " " + v).join(" · ") || "No matched dates",
    "Usage report dates": [activity?.["Report Refresh Date"], apps?.["Report Refresh Date"]].filter(Boolean).join(" / ") || "Unmatched",
  };
}

function inactiveStatus(at: string, service?: Csv, app?: Csv) {
  if (app && recentUsage(app, at)) {
    const appAge = elapsedDays(app["Report Refresh Date"], app["Last Activity Date"]);
    if (appAge !== null && appAge < 90 || ["Windows", "Mac", "Mobile", "Web"].some(k => truth(app[k]))) return "Recent activity";
  }
  if (!service) return "Unmatched usage";
  if (!recentUsage(service, at)) return "Verify report date";
  const refresh = service["Report Refresh Date"];
  const ages = Object.entries(service).filter(([k,v]) => k.endsWith(" Last Activity Date") && v)
    .map(([,v]) => elapsedDays(refresh, v));
  if (ages.some(age => age !== null && age < 90)) return "Recent activity";
  const assigned = Object.keys(service).filter(k => /^Has .+ License$/.test(k) && truth(service[k]))
    .map(k => elapsedDays(refresh, service[k.slice(4) + " Assign Date"]));
  if (assigned.some(days => days !== null && days < 90)) return "New assignment";
  if (!assigned.length || assigned.includes(null) || !ages.length || ages.includes(null)) return "Verify history";
  return "Inactive 90+ days";
}

export function serviceActivitySummary(data: ReportData) {
  const current = data.activity?.filter(r => recentUsage(r, data.at)) ?? [];
  if (!current.length) return "";
  const active = current.filter(r => inactiveStatus(data.at, r) === "Recent activity").length;
  return active + " of " + current.length + " current tenant usage rows show service activity in 90 days";
}

// Company plans apply once to the tenant. Only provisioned, enabled user features can be compared.
function userPlans(product: Product | undefined, disabled: string[]) {
  if (product?.appliesTo !== "User" || product.capabilityStatus !== "Enabled" ||
      !product.servicePlans?.length || !Array.isArray(disabled)) return null;
  const active: Plan[] = [];
  for (const plan of product.servicePlans) {
    if (plan.appliesTo === "Company") continue;
    if (plan.appliesTo !== "User" || !plan.servicePlanId) return null;
    if (disabled.includes(plan.servicePlanId)) continue;
    if (plan.provisioningStatus !== "Success") return null;
    active.push(plan);
  }
  return active;
}

// Compare a single removal at a time. Identical products can cover each other, never count both.
function overlap(licenses: NonNullable<Account["assignedLicenses"]>, products: Map<string, Product>, prices: Prices) {
  const plans = new Map<string, Set<string>>();
  for (const license of licenses) {
    const enabled = userPlans(products.get(license.skuId), license.disabledPlans);
    if (!enabled) return null;
    if (enabled.length) plans.set(license.skuId, new Set(enabled.map(plan => plan.servicePlanId)));
  }
  const candidates = [...plans].filter(([id, own]) => [...own].every(plan =>
    [...plans].some(([other, covered]) => other !== id && covered.has(plan))));
  return candidates.map(([id, covered]) => {
    const product = products.get(id)!;
    return { product, count: covered.size, cost: cost(product, prices) };
  }).sort((a,b) => (b.cost ?? -1) - (a.cost ?? -1));
}

export function analyse(tenant: Customer, data: ReportData, category: Category, prices: Prices,
  exclusions: Record<string, string[]>, modelUsage: boolean, modelPlans = true): Finding[] {
  const rows = collectFindings(tenant, data, category, prices, exclusions, modelUsage, modelPlans);
  for (const row of rows) row.action = findingAction(category, row);
  return rows.sort(comparePriority);
}

function collectFindings(tenant: Customer, data: ReportData, category: Category, prices: Prices,
  exclusions: Record<string, string[]>, modelUsage: boolean, modelPlans: boolean): Finding[] {
  if (category !== "Blocked & licensed" && category !== "Inactive licences" && category !== "Overlapping licences" &&
      category !== "Licence assignment errors" && category !== "Licence optimisation" && category !== "Subscription capacity" &&
      category !== "Mailbox capacity" && category !== "Synced privileged users" && category !== "Standing privileged roles") {
    return workloadFindings(tenant, data, category);
  }
  const rows: Finding[] = [];
  const products = new Map(data.products?.map(p => [p.skuId, p]));
  const users = new Map(data.users?.map(u => [u.id, u]));
  const activity = usageIndex(data.activity);
  const apps = usageIndex(data.apps);
  const maskedUsage = !!data.activity?.length && data.activity.every(r =>
    /^(?:[a-f\d]{32}|[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})$/i.test(r["User Principal Name"]?.trim() ?? ""));
  const lastSignIns = new Map(data.signIns?.map(u => [u.id, u.signInActivity?.lastSuccessfulSignInDateTime]));
  const skuName = (id: string) => products.has(id) ? productName(products.get(id)!) : id;
  const identity = (u: Account) => ({ Name: u.displayName, Department: u.department || "—", "User ID": u.id });
  const nextKey = (id: string) => reportRowKey(tenant.id, category, data.at, id, rows.length);
  const add = (id: string, subject: string, status: string, attention: boolean, fields: Finding["fields"], extra: Finding["extra"]) => {
    const row: Finding = { key: nextKey(id), tenant, subject: subject || id, status, attention, fields, extra,
      verify: !attention && ["Unknown", "Verify assignment", "Verify report date", "Incomplete plans", "Price needed", "Select plans", "Review usage"].includes(status) };
    rows.push(row);
    return row;
  };
  if (category === "Mailbox capacity") {
    for (const [i, box] of (data.mailboxes ?? []).entries()) {
      const used = bytes(box["Storage Used (Byte)"]);
      const limit = bytes(box["Prohibit Send/Receive Quota (Byte)"]);
      const send = bytes(box["Prohibit Send Quota (Byte)"]);
      const warning = bytes(box["Issue Warning Quota (Byte)"]);
      const percent = used !== null && limit ? 100 * used / limit : undefined;
      const stale = box.Source !== "Exchange Online" && !recentUsage(box, data.at);
      const status = stale ? "Verify report date" : used === null ? "Unknown" : limit && used >= limit ? "At limit" :
        send && used >= send ? "Send limit" : warning && used >= warning ? "Warning quota" :
        percent === undefined ? "Unknown" : percent >= 85 ? "Near limit" : "Below 85%";
      const principal = box["User Principal Name"]?.trim();
      const address = principal?.includes("@") ? principal : "";
      const display = box["Display Name"]?.trim();
      const name = display && !/^(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i.test(display) ? display : address;
      const row = add(data.at + "/" + i, name || "Unnamed mailbox " + (i + 1), status, !stale && status !== "Below 85%" && status !== "Unknown",
        { Used: size(used), Limit: size(limit || null), Free: size(used !== null && limit ? Math.max(0, limit - used) : null),
          Archive: truth(box["Has Archive"]) ? "Enabled" : /^(false|no|0)$/i.test(box["Has Archive"]) ? "Off" : "Unknown" },
        { UPN: address, Source: box.Source || "Microsoft 365 usage report", "Warning quota": size(warning), "Send quota": size(send), "Deleted items": size(bytes(box["Deleted Item Size (Byte)"])),
          Items: box["Item Count"] || "Unknown", "Last activity": box["Last Activity Date"] || "Unknown", "Report date": box["Report Refresh Date"] || "Unknown" });
      row.percent = percent;
    }
    return rows.sort((a,b) => (b.percent ?? -1) - (a.percent ?? -1));
  }
  if (category === "Licence assignment errors") {
    for (const u of users.values()) {
      if (!Array.isArray(u.licenseAssignmentStates) || (!u.licenseAssignmentStates.length && u.assignedLicenses?.length)) {
        if (u.assignedLicenses?.length || !Array.isArray(u.assignedLicenses)) {
          add(u.id, u.userPrincipalName, "Unknown", false, { Product: "—", Error: "Assignment states unavailable", Via: "—" }, identity(u));
        }
        continue;
      }
      for (const a of u.licenseAssignmentStates) {
        const issue = ["Error", "ActiveWithError"].includes(a.state) || !!a.error && a.error !== "None";
        const known = issue || ["Active", "Disabled"].includes(a.state);
        add([u.id, a.skuId, a.assignedByGroup || "direct"].join("/"), u.userPrincipalName,
          known ? a.state || "Error" : "Unknown", issue,
          { Product: skuName(a.skuId), Error: a.error || "—", Via: a.assignedByGroup ? "Group" : "Direct" },
          { ...identity(u), "Product ID": a.skuId, "Group ID": a.assignedByGroup || "—", Updated: a.lastUpdatedDateTime || "Unknown" });
      }
    }
    return rows.sort((a,b) => Number(b.attention) - Number(a.attention));
  }
  if (category === "Synced privileged users" || category === "Standing privileged roles") {
    const roles = new Map(data.roles?.map(r => [r.id, r]));
    for (const assignment of data.instances ?? []) {
      const u = users.get(assignment.principalId);
      const role = roles.get(assignment.roleDefinitionId);
      if (category === "Synced privileged users" && u?.onPremisesSyncEnabled !== true) continue;
      if (role?.isPrivileged === false || assignment.assignmentType === "Activated") continue;
      const now = Date.parse(data.at);
      if ((assignment.startDateTime && Date.parse(assignment.startDateTime) > now) ||
          (assignment.endDateTime && Date.parse(assignment.endDateTime) <= now)) continue;
      const validDates = (!assignment.startDateTime || Number.isFinite(Date.parse(assignment.startDateTime))) &&
        (!assignment.endDateTime || Number.isFinite(Date.parse(assignment.endDateTime)));
      const direct = validDates && role?.isPrivileged === true && assignment.assignmentType === "Assigned" && assignment.memberType === "Direct";
      add(assignment.id, u?.userPrincipalName || u?.displayName || assignment.principalId, !direct ? "Verify assignment" : assignment.endDateTime ? "Time-bound" : "Standing", direct && !assignment.endDateTime,
        { Role: role?.displayName || assignment.roleDefinitionId, Scope: assignment.directoryScopeId || assignment.appScopeId || "Unknown",
          Ends: assignment.endDateTime || "No expiry" },
        { ...(u ? identity(u) : { "Principal ID": assignment.principalId }), "Assignment type": assignment.assignmentType, Membership: assignment.memberType,
          Privileged: role?.isPrivileged === true ? "Yes" : "Unknown", Start: assignment.startDateTime || "Unknown", "Instance ID": assignment.id });
    }
    return rows;
  }
  if (category === "Subscription capacity") {
    for (const p of products.values()) {
      const enabled = p.prepaidUnits?.enabled;
      const remaining = enabled == null || p.consumedUnits == null ? null : enabled - p.consumedUnits;
      const basis = capacityBasis(p, data.subscriptions);
      const unit = basis === "Standard" ? cost(p, prices) : null;
      const priced = basis !== "Standard" ? basis : unit === null ? "Unpriced" : unit === 0 ? "Zero rate" : "Priced";
      const spare = remaining !== null && remaining > 0 && basis === "Standard" && unit !== 0;
      add(p.skuId, productName(p), !p.capabilityStatus ? "Unknown" : p.capabilityStatus !== "Enabled" ? p.capabilityStatus : remaining == null ? "Unknown" :
        remaining < 0 ? "Over capacity" : remaining === 0 ? "Fully allocated" : "Available seats",
        (remaining !== null && remaining < 0) || !!p.capabilityStatus && p.capabilityStatus !== "Enabled",
        { Basis: priced, Enabled: String(enabled ?? "—"), Assigned: String(p.consumedUnits ?? "—"), Available: String(remaining ?? "—"),
          "Idle cost / mo": spare ? money(unit === null ? null : remaining * unit) : "—" },
        { SKU: p.skuPartNumber, "Product ID": p.skuId, "Applies to": p.appliesTo, "Seat price": basis === "Standard" ? money(unit) : "Excluded",
          "Cost basis": basis !== "Standard" ? "Inventory only" : unit === null ? "Enter a contracted rate" :
            unit === 0 ? "Zero rate" : "Contracted price supplied. Verify renewal terms." });
    }
    return rows;
  }

  const catalogue = category === "Licence optimisation" ? [...products.values()] : [];
  const bases = new Map(catalogue.map(p => [p.skuId, capacityBasis(p, data.subscriptions)]));
  const offers = catalogue.flatMap(p => {
    const price = cost(p, prices);
    const enabled = price === null ? null : userPlans(p, []);
    return price !== null && enabled?.length ? [{ p, price, plans: new Set(enabled.map(s => s.servicePlanId)) }] : [];
  });
  const cached = new Map<string, { price: number; names: string } | null>();
  for (const u of users.values()) {
    if (u.accountEnabled == null || !Array.isArray(u.assignedLicenses)) {
      add(u.id, u.userPrincipalName, "Unknown", false, { Licences: "—", "Cost / mo": "—" },
        { ...identity(u), Reason: u.accountEnabled == null ? "Sign-in status unavailable" : "Licence assignments unavailable" });
      continue;
    }
    const assigned = u.assignedLicenses ?? [];
    if (!assigned.length || (category === "Blocked & licensed" ? u.accountEnabled !== false : u.accountEnabled !== true)) continue;
    const address = u.userPrincipalName?.trim().toLowerCase();
    const evidence = usageEvidence(data.at, activity.get(address), apps.get(address));
    const names = assigned.map(a => skuName(a.skuId)).join(" + ");
    const charges = assigned.map(a => products.has(a.skuId) ? cost(products.get(a.skuId)!, prices) : null);
    const total = charges.includes(null) ? null : charges.reduce<number>((sum, n) => sum + n!, 0);
    const extra: Finding["extra"] = { ...identity(u),
      "Assigned via": u.licenseAssignmentStates?.map(a => skuName(a.skuId) + " · " + (a.assignedByGroup || "Direct") + " · " + a.state).join(" | ") || "Unknown" };
    if (data.activity || data.apps) Object.assign(extra, evidence);
    if (category === "Blocked & licensed") {
      const fields: Finding["fields"] = { Licences: names, "Cost / mo": money(total) };
      if (data.activity) fields["Last activity"] = evidence["Latest service activity"];
      add(u.id, u.userPrincipalName, "Review retention", true, fields, extra);
      continue;
    }
    if (category === "Inactive licences") {
      const service = activity.get(address);
      const usage = inactiveStatus(data.at, service, apps.get(address));
      const last = lastSignIns.get(u.id) ?? "";
      const age = elapsedDays(data.at, last);
      const unmatched = usage === "Unmatched usage";
      const masked = unmatched && maskedUsage;
      const status = !unmatched ? usage : age === null ? "No matched activity" :
        age >= 90 ? "Sign-in 90+ days ago" : "Recent sign-in";
      const stale = usage === "Inactive 90+ days";
      const row = add(u.id, u.userPrincipalName, status, stale,
        { Licences: names, "Last service activity": masked ? "Masked identity" : evidence["Latest service activity"],
          "Last successful sign-in": age === null ? "Unknown" : last.slice(0, 10), "Cost / mo": stale ? money(total) : "—" },
        { ...extra, "Usage match": service ? "Matched" : activity.has(address) ? "Duplicate account" :
            masked ? "Masked identifier" : "Unmatched",
          "Evidence basis": unmatched ? "Verify usage. Sign-ins alone cannot confirm licence inactivity." : "Microsoft 365 usage",
          "Successful sign-in UTC": age === null ? "Unknown" : last,
          "Latest app activity": apps.get(address)?.["Last Activity Date"] || "Unknown",
          "Service licence dates": Object.entries(service ?? {}).filter(([k,v]) => k.endsWith(" License Assign Date") && v)
            .map(([k,v]) => k.replace(" License Assign Date", "") + " " + v).join(", ") || "Unknown" });
      row.verify = !stale && status !== "Recent activity" && status !== "New assignment";
      if (masked) row.gap = "Masked usage identities";
      continue;
    }
    if (category === "Overlapping licences") {
      if (assigned.length < 2) continue;
      const candidates = overlap(assigned, products, prices);
      const match = candidates?.[0];
      add(u.id, u.userPrincipalName, !candidates ? "Incomplete plans" : match ? "Plan overlap" : "Distinct plans", !!match,
        { Candidate: match ? productName(match.product) : "—", "Covered plans": match ? String(match.count) : "—",
          "Candidate / mo": match ? money(match.cost) : "—" },
        { ...extra, "Assigned products": names, "Other possible candidates": candidates?.slice(1).map(m => productName(m.product)).join(", ") || "—",
          "Comparison": "Enabled user plans only. Alternatives are mutually exclusive." });
      continue;
    }
    const basis = [...new Set(assigned.map(a => bases.get(a.skuId) ?? "Unverified"))];
    const inventory = basis.every(b => ["Developer", "Free", "Viral trial", "Trial"].includes(b)) &&
      charges.every(value => value === null);
    // Defer per-account plan maps while the unpriced comparison is closed.
    if (!modelPlans) {
      const row = add(u.id, u.userPrincipalName, inventory ? "Inventory only" : "Price needed", false,
        { Current: names, Basis: basis.join(", "), "Saving / mo": "—" },
        { ...extra, "Current monthly": inventory ? "—" : "Unpriced" });
      row.inventoryOnly = inventory;
      continue;
    }
    const plans = new Map<string, string>();
    let complete = true;
    for (const license of assigned) {
      const enabled = userPlans(products.get(license.skuId), license.disabledPlans);
      if (!enabled) complete = false;
      for (const plan of enabled ?? []) plans.set(plan.servicePlanId, plan.name || plan.servicePlanName);
    }
    const app = apps.get(address);
    const service = activity.get(address);
    const unused: string[] = [];
    if (modelUsage && app && service) {
      const no = (field: string) => /^(no|false|0)$/i.test(app[field]?.trim());
      const period = (r: Csv) => recentUsage(r, data.at);
      const noDesktop = period(app) && no("Windows") && no("Mac") && (truth(app.Mobile) || truth(app.Web));
      const noTeams = period(service) && period(app) && no("Teams") && truth(service["Has Teams License"]) &&
        !service["Teams Last Activity Date"] &&
        Date.parse(service["Report Refresh Date"]) - Date.parse(service["Teams License Assign Date"]) >= 90 * 86400000;
      for (const license of assigned) {
        for (const plan of products.get(license.skuId)?.servicePlans ?? []) {
          if (plan.appliesTo === "User" && plans.has(plan.servicePlanId) && ((noTeams && plan.servicePlanName === "TEAMS1") ||
              (noDesktop && ["OFFICESUBSCRIPTION", "OFFICE_BUSINESS"].includes(plan.servicePlanName)))) {
            unused.push(plan.servicePlanId);
          }
        }
      }
    }
    const waived = new Set(exclusions[nextKey(u.id)] ?? unused);
    const required = [...plans.keys()].filter(id => !waived.has(id)).sort();
    const cacheKey = JSON.stringify(required);
    if (complete && total !== null && required.length && !cached.has(cacheKey)) {
      let best: { price: number; names: string } | null = null;
      for (const [i, a] of offers.entries()) {
        const missing = required.filter(id => !a.plans.has(id));
        if (!missing.length && (!best || a.price < best.price)) best = { price: a.price, names: productName(a.p) };
        if (missing.length) for (let j = i + 1; j < offers.length; j++) {
          const b = offers[j];
          if ((!best || a.price + b.price < best.price) && missing.every(id => b.plans.has(id))) {
            best = { price: a.price + b.price, names: productName(a.p) + " + " + productName(b.p) };
          }
        }
      }
      cached.set(cacheKey, best);
    }
    const candidate = complete && total !== null ? cached.get(cacheKey) : null;
    const saving = candidate && total !== null && candidate.price < total ? total - candidate.price : 0;
    const status = inventory ? "Inventory only" : !complete ? "Incomplete plans" : !required.length ? "Select plans" : total === null ? "Price needed" :
      saving ? waived.size ? "What-if saving" : "Lower price" :
      evidence["Active services (90d)"] === "None observed" ? "Review usage" : "No cheaper match";
    const row = add(u.id, u.userPrincipalName, status, saving > 0,
      { Current: names, Basis: basis.join(", "), "90d services": evidence["Active services (90d)"], "90d apps": evidence["Apps (90d)"],
        Alternative: saving ? candidate!.names : "—", "Saving / mo": saving ? money(saving) : "—" },
      { ...extra, "Current monthly": inventory ? "—" : money(total), "Modelled monthly": saving ? money(candidate!.price) : "—",
        "Excluded features": [...waived].map(key => plans.get(key)).join(", ") || "None" });
    row.inventoryOnly = inventory;
    row.plans = plans;
    row.excluded = [...waived];
  }
  return rows.sort((a,b) => Number(b.attention) - Number(a.attention));
}
