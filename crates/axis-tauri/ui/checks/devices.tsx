import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { DevicesList } from "../src/components/DevicesList";
import "../src/styles";

const device = {
  id: "sample", deviceName: "LAB-LAPTOP-001", operatingSystem: "Windows",
  userPrincipalName: "sample@example.invalid", complianceState: "compliant",
};
const host = document.createElement("div");
host.className = "workspace-master";
const fallback = document.createElement("button");
document.body.append(host, fallback);
const root = createRoot(host);

async function checkDevices() {
  let selected = "";
  flushSync(() => root.render(
    <DevicesList devices={[device]} loading={false} error={null} truncated={false}
      fetchedAt="2026-01-01T12:00:00Z" onRefresh={() => {}} onSelect={id => { selected = id; }} />
  ));
  const name = host.querySelector<HTMLButtonElement>(".device-inventory button.list-name");
  if (!name || name.tabIndex < 0) throw new Error("Device name must be a keyboard-accessible button.");
  const header = host.querySelector(".page-header-desc")!;
  const toolbar = host.querySelector(".device-toolbar")!;
  const panel = host.querySelector(".axis-panel")!;
  const refresh = host.querySelector(".page-header-actions .axis-btn")!;
  await document.fonts.ready;
  for (const theme of ["dark", "light"]) {
    for (const density of ["compact", "comfortable"]) {
      Object.assign(document.documentElement.dataset, { theme, density });
      for (const width of [1090, 480, 320]) {
        host.style.width = width + "px";
        const context = `${theme} ${density} ${width}px`;
        for (const button of [fallback, name]) {
          const css = getComputedStyle(button);
          const parent = getComputedStyle(button.parentElement!);
          if (css.appearance !== "none" || css.backgroundColor !== "rgba(0, 0, 0, 0)" ||
              css.borderWidth !== "0px" || css.fontSize !== parent.fontSize || css.fontFamily !== parent.fontFamily) {
            throw new Error(`Native button styling in ${context} on ${button.className || "unclassed button"}`);
          }
        }
        const link = getComputedStyle(name);
        if (link.padding !== "0px" || link.color === getComputedStyle(name.parentElement!).color) {
          throw new Error(`Device name lost its inline link styling in ${context}`);
        }
        if (getComputedStyle(refresh).borderWidth === "0px" || refresh.clientHeight <= name.clientHeight) {
          throw new Error(`Refresh lost its action button styling in ${context}`);
        }
        if ([header, toolbar, panel].some(el => el.scrollWidth > el.clientWidth) ||
            toolbar.getBoundingClientRect().bottom >= panel.getBoundingClientRect().top) {
          throw new Error(`Device list clips or lacks spacing in ${context}`);
        }
      }
    }
  }
  name.focus();
  if (document.activeElement !== name || getComputedStyle(name).outlineStyle === "none") {
    throw new Error("Device name has no visible keyboard focus.");
  }
  name.click();
  if (selected !== device.id) throw new Error("Device selection failed.");
  // Exercise the same split and container queries as the client workspace.
  host.className = "shell-main";
  host.style.height = "640px";
  flushSync(() => root.render(
    <DevicesList devices={[device]} loading={false} error={null} truncated={false}
      fetchedAt="2026-01-01T12:00:00Z" onRefresh={() => {}} onSelect={() => {}}
      selectedId={device.id} onInitialSelect={() => {}} inspector={<div>Device details</div>} />
  ));
  const inventory = host.querySelector<HTMLElement>(".workspace-master .axis-panel")!;
  const inspector = host.querySelector<HTMLElement>(".workspace-inspector")!;
  const reviewLink = inventory.querySelector<HTMLButtonElement>("button.list-name")!;
  for (const theme of ["dark", "light"]) {
    for (const density of ["compact", "comfortable"]) {
      Object.assign(document.documentElement.dataset, { theme, density });
      for (const width of [1260, 778, 600]) {
        host.style.width = width + "px";
        const context = `${theme} ${density} ${width}px`;
        if (inventory.scrollWidth > inventory.clientWidth || !inspector.clientWidth || !reviewLink.clientWidth ||
            inventory.getBoundingClientRect().right > inspector.getBoundingClientRect().left + 1 && width >= 960) {
          throw new Error(`Device review clips in ${context}`);
        }
        const link = getComputedStyle(reviewLink);
        if (link.appearance !== "none" || link.backgroundColor !== "rgba(0, 0, 0, 0)" || link.padding !== "0px") {
          throw new Error(`Device review lost inline button styling in ${context}`);
        }
      }
    }
  }
  document.body.dataset.result = "passed";
}

checkDevices().catch(error => {
  document.body.dataset.error = error instanceof Error ? error.message : String(error);
});
