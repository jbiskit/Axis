import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { currentSessionGeneration } from "./useSessionRequest";
import type { InventoryList, InventoryResponse } from "../types/inventory";

export const INVENTORY_TTL_MS = 60 * 60 * 1000;
const MAX_CACHED_LISTS = 48;

type Loader = () => Promise<InventoryResponse<unknown>>;
type Key = Loader | string;
type Snapshot = {
  roleCoverage?: InventoryList<unknown>["roleCoverage"];
  attemptedAt?: string;
  stale?: boolean;
  items: unknown[];
  truncated: boolean;
  fetchedAt: string | null;
  error: string | null;
  loading: boolean;
};
type Entry = {
  invalidated?: boolean;
  loader: Loader;
  snapshot: Snapshot;
  freshUntil: number;
  pending?: Promise<void>;
  refreshQueued: boolean;
  listeners: Set<() => void>;
};

const EMPTY: Snapshot = { items: [], truncated: false, fetchedAt: null, error: null, loading: false };
const cache = new Map<Key, Entry>();
const observers = new Map<Key, Set<() => void>>();

/** Read an inspector's cached result without loading it or keeping it alive on list refresh. */
export function useCachedInventory<T>(key: string) {
  const [session] = useState(currentSessionGeneration);
  const subscribe = useCallback((notify: () => void) => {
    const listeners = observers.get(key) ?? new Set<() => void>();
    listeners.add(notify);
    observers.set(key, listeners);
    return () => {
      listeners.delete(notify);
      if (!listeners.size) observers.delete(key);
    };
  }, [key]);
  const snapshot = useSyncExternalStore(subscribe, () => {
    const entry = cache.get(key);
    return session === currentSessionGeneration() && entry && entry.freshUntil > Date.now()
      ? entry.snapshot : null;
  });
  return snapshot as (Omit<Snapshot, "items"> & { items: T[] }) | null;
}

function discard(key: Key) {
  cache.delete(key);
  observers.get(key)?.forEach(notify => notify());
}

/** Called immediately after the session generation changes. Old jobs cannot publish into a new entry. */
export function clearInventoryCache(): void {
  cache.clear();
  observers.forEach(listeners => listeners.forEach(notify => notify()));
}

function trimCache() {
  const now = Date.now();
  for (const [key, entry] of cache) {
    if (entry.pending || entry.listeners.size) continue;
    if (entry.freshUntil <= now || cache.size > MAX_CACHED_LISTS) discard(key);
  }
}

function entryFor(key: Key, loader: Loader): Entry {
  let entry = cache.get(key);
  if (!entry) {
    entry = { loader, snapshot: EMPTY, freshUntil: 0, refreshQueued: false, listeners: new Set() };
  } else {
    cache.delete(key); // Most recently used lists go last.
  }
  cache.set(key, entry);
  return entry;
}

function publish(key: Key, entry: Entry, snapshot: Snapshot) {
  entry.snapshot = snapshot;
  entry.listeners.forEach((listener) => listener());
  observers.get(key)?.forEach(notify => notify());
}

/** Discard unused lists and revalidate only visible ones, including reads that started before a write. */
export function invalidateInventories(matches: (key: Key) => boolean = () => true): void {
  for (const [key, entry] of [...cache]) {
    if (!matches(key)) continue;
    entry.invalidated = true;
    entry.freshUntil = 0;
    if (!entry.listeners.size) {
      discard(key);
    } else if (entry.pending) {
      entry.refreshQueued = true;
    } else {
      void loadInventory(key, entry.loader, false, currentSessionGeneration());
    }
  }
}

async function loadInventory(key: Key, loader: Loader, force: boolean, session: number) {
  if (session !== currentSessionGeneration()) return;
  const entry = entryFor(key, loader);
  if (force && typeof key === "string") {
    const family = key.split(":")[0];
    invalidateInventories((other) => other !== key && typeof other === "string" && other.startsWith(family + ":"));
  }
  if (entry.pending) {
    // A post-write refresh must see data newer than an already running read.
    if (force) entry.refreshQueued = true;
    return entry.pending;
  }
  if (!force && entry.freshUntil > Date.now()) return;

  const current = () => session === currentSessionGeneration() && cache.get(key) === entry;
  entry.pending = Promise.resolve().then(async () => {
    while (current()) {
      entry.refreshQueued = false;
      const attemptedAt = new Date().toISOString();
      let next: Snapshot;
      try {
        const { list, error, transient } = await loader();
        const last = entry.snapshot;
        if (error && transient && !entry.invalidated && last.fetchedAt && (!last.error || last.stale)) {
          next = { ...last, stale: true, loading: false,
            error: `Refresh failed. Showing data from ${new Date(last.fetchedAt).toLocaleString()}. ${error}` };
        } else {
          next = { ...list, error, loading: false };
          if (error && !list.items.length && !list.roleCoverage) next.fetchedAt = null;
        }
      } catch (error) {
        next = { ...EMPTY, error: error instanceof Error ? error.message : "Failed to load inventory" };
      }
      if (!current()) return;
      if (entry.refreshQueued) continue;
      delete entry.pending;
      entry.invalidated = false;
      next.attemptedAt = attemptedAt;
      entry.freshUntil = next.error ? 0 : Date.now() + INVENTORY_TTL_MS;
      publish(key, entry, next);
      trimCache();
      return;
    }
  });
  publish(key, entry, { ...entry.snapshot, loading: true });
  return entry.pending;
}

/** Use module-level loaders for unfiltered lists. Filtered lists also supply a stable family:query key. */
export function useInventory<T>(
  loader: () => Promise<InventoryResponse<T>>,
  enabled: boolean,
  signedIn: boolean,
  queryKey?: string,
) {
  const [session] = useState(currentSessionGeneration);
  const key: Key = queryKey ?? loader;
  const active = enabled && signedIn;
  const subscribe = useCallback((listener: () => void) => {
    if (!active || session !== currentSessionGeneration()) return () => {};
    const entry = entryFor(key, loader);
    entry.listeners.add(listener);
    trimCache();
    return () => {
      entry.listeners.delete(listener);
      trimCache();
    };
  }, [active, key, loader, session]);
  const snapshot = useSyncExternalStore(subscribe, () =>
    active && session === currentSessionGeneration() ? cache.get(key)?.snapshot ?? EMPTY : EMPTY,
  );
  const load = useCallback(async (force: boolean) => {
    if (signedIn) await loadInventory(key, loader, force, session);
  }, [key, loader, session, signedIn]);

  useEffect(() => {
    if (active) void load(false);
  }, [active, load]);

  useEffect(() => {
    if (!active || snapshot.loading || snapshot === EMPTY) return;
    const revalidate = () => {
      if (!document.hidden && !cache.get(key)?.pending) void load(false);
    };
    const until = cache.get(key)?.freshUntil;
    const timer = until ? window.setTimeout(revalidate, Math.max(0, until - Date.now())) : undefined;
    window.addEventListener("focus", revalidate);
    window.addEventListener("online", revalidate);
    document.addEventListener("visibilitychange", revalidate);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", revalidate);
      window.removeEventListener("online", revalidate);
      document.removeEventListener("visibilitychange", revalidate);
    };
  }, [active, key, load, snapshot]);

  return useMemo(() => ({
    ...snapshot,
    items: snapshot.items as T[],
    loading: active && (snapshot === EMPTY || snapshot.loading),
    reload: () => load(true),
  }), [active, load, snapshot]);
}
