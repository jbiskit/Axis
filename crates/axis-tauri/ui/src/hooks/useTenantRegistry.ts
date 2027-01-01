import { useCallback, useEffect, useState } from "react";
import type { StoredSignIn, TenantGlance } from "../types/glance";
import type { TenantInventory } from "../lib/tauri";

const key = "axis.tenantRegistry.v1";

export type Tenant = {
  id: string;
  name: string;
  tags: string[];
  summary?: TenantInventory;
  issue?: "Incomplete inventory" | "Refresh failed";
};

function readRegistry(): Tenant[] {
  const rows: Tenant[] = JSON.parse(localStorage.getItem(key) ?? "[]");
  if (!Array.isArray(rows) || !rows.every(row =>
    row && typeof row.id === "string" && typeof row.name === "string" &&
    Array.isArray(row.tags) && row.tags.every(tag => typeof tag === "string") &&
    (!row.summary || (typeof row.summary.at === "string" && Number.isFinite(row.summary.devices) &&
      Number.isFinite(row.summary.noncompliant) && (row.summary.rate === null || Number.isFinite(row.summary.rate)))) &&
    (!row.issue || row.issue === "Incomplete inventory" || row.issue === "Refresh failed")
  )) throw new Error("Invalid tenant registry");
  return rows;
}

export function useTenantRegistry(id: string | null, glance: TenantGlance | null, error: string | null) {
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [storageError, setStorageError] = useState(false);

  const update = useCallback((change: (rows: Tenant[]) => Tenant[]) => {
    try {
      const rows = readRegistry();
      const next = change(rows);
      if (next !== rows) localStorage.setItem(key, JSON.stringify(next));
      setTenants(next);
      setStorageError(false);
      return true;
    } catch {
      setStorageError(true);
      return false;
    }
  }, []);

  // Only persist device totals for explicitly registered tenants. Failed reads retain the last complete totals.
  const sync = useCallback((register: boolean, saved: StoredSignIn[] = []) => update(rows => {
    const byId = new Map(rows.map(row => [row.id, row]));
    let changed = false;
    for (const client of saved) {
      const tenantId = client.tenantId?.trim().toLowerCase();
      if (!tenantId) continue;
      const previous = byId.get(tenantId);
      if (previous && previous.name !== tenantId) continue;
      const name = client.tenantName?.trim() || client.tenantDomain?.trim() || tenantId;
      if (previous?.name === name) continue;
      byId.set(tenantId, previous ? { ...previous, name } : { id: tenantId, name, tags: [] });
      changed = true;
    }
    if (id && glance && (register || byId.has(id))) {
      const row: Tenant = byId.get(id) ?? { id, name: id, tags: [] };
      const issue = error ? "Refresh failed" : !glance.devices.complete ? "Incomplete inventory" : undefined;
      byId.set(id, {
        ...row,
        name: error ? row.name : glance.organizationName?.trim() || row.name,
        issue,
        summary: issue ? row.summary : {
          at: glance.fetchedAt, devices: glance.devices.total,
          noncompliant: glance.compliance.noncompliant, rate: glance.compliance.ratePercent,
        },
      });
    } else if (!changed) return rows;
    return [...byId.values()];
  }), [id, glance, error, update]);

  useEffect(() => { sync(false); }, [sync]);
  return { tenants, storageError, sync, update };
}
