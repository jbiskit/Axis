import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { currentSessionGeneration } from "./useSessionRequest";
import type { InventoryResponse } from "../types/inventory";

export const INVENTORY_TTL_MS = 60 * 60 * 1000;
const MAX_CACHED_LISTS = 48;

type Loader = () => Promise<InventoryResponse<unknown>>;
type Key = Loader | string;
type Snapshot = {
  items: unknown[];
  truncated: boolean;
  fetchedAt: string | null;
  error: string | null;
  loading: boolean;
};
type Entry = {
  loader: Loader;
  snapshot: Snapshot;
  freshUntil: number;
  pending?: Promise<void>;
  refreshQueued: boolean;
  listeners: Set<() => void>;
};

const EMPTY: Snapshot = { items: [], truncated: false, fetchedAt: null, error: null, loading: false };
const cache = new Map<Key, Entry>();

/** Called immediately after the session generation changes. Old jobs cannot publish into a new entry. */
export function clearInventoryCache(): void {
  cache.clear();
}

function trimCache() {
  const now = Date.now();
  for (const [key, entry] of cache) {
    if (entry.pending || entry.listeners.size) continue;
    if (entry.freshUntil <= now || cache.size > MAX_CACHED_LISTS) cache.delete(key);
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

function publish(entry: Entry, snapshot: Snapshot) {
  entry.snapshot = snapshot;
  entry.listeners.forEach((listener) => listener());
}

/** Discard unused lists and revalidate only visible ones, including reads that started before a write. */
export function invalidateInventories(matches: (key: Key) => boolean = () => true): void {
  for (const [key, entry] of [...cache]) {
    if (!matches(key)) continue;
    if (!entry.listeners.size) {
      cache.delete(key);
    } else if (entry.pending) {
      entry.refreshQueued = true;
    } else {
      entry.freshUntil = 0;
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
      let next: Snapshot;
      try {
        const { list, error } = await loader();
        next = { ...list, error, loading: false };
      } catch (error) {
        next = { ...EMPTY, error: error instanceof Error ? error.message : "Failed to load inventory" };
      }
      if (!current()) return;
      if (entry.refreshQueued) continue;
      delete entry.pending;
      entry.freshUntil = next.error ? 0 : Date.now() + INVENTORY_TTL_MS;
      publish(entry, next);
      trimCache();
      return;
    }
  });
  publish(entry, { ...entry.snapshot, loading: true });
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

  return useMemo(() => ({
    ...snapshot,
    items: snapshot.items as T[],
    loading: active && (snapshot === EMPTY || snapshot.loading),
    reload: () => load(true),
  }), [active, load, snapshot]);
}
