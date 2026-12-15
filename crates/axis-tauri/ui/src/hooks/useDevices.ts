import { fetchManagedDevices } from "../lib/tauri";
import { useInventory } from "./useInventory";

async function loadDevices() {
  const { list: { devices, ...metadata }, ...response } = await fetchManagedDevices();
  return { ...response, list: { ...metadata, items: devices } };
}

export function useDevices(enabled: boolean, signedIn: boolean) {
  return useInventory(loadDevices, enabled, signedIn);
}
