import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "vite";

const browser = process.env.AXIS_UI_BROWSER || [process.env["ProgramFiles(x86)"], process.env.ProgramFiles]
  .filter(Boolean)
  .map(dir => join(dir, "Microsoft/Edge/Application/msedge.exe"))
  .find(existsSync);
if (!browser) throw new Error("Set AXIS_UI_BROWSER to the path of Edge or Chromium.");

// Render locally from disk with an isolated profile. No dev server, Graph or Tauri session.
const outDir = mkdtempSync(join(tmpdir(), "axis-ui-"));
try {
  await build({
    configFile: false,
    publicDir: false,
    logLevel: "error",
    define: { "process.env.NODE_ENV": '"production"' },
    build: {
      outDir,
      emptyOutDir: false,
      lib: {
        entry: "checks/devices.tsx",
        name: "DevicePreview",
        formats: ["iife"],
        fileName: () => "devices.js",
        cssFileName: "devices",
      },
    },
  });
  const html = join(outDir, "index.html");
  writeFileSync(html, `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="devices.css">
    <body><script src="devices.js"></script></body>`);
  const dom = execFileSync(browser, [
    "--headless=new", "--no-first-run", "--disable-background-networking", "--disable-component-update",
    // Let document.fonts.ready and the layout checks finish before Edge dumps the DOM.
    "--virtual-time-budget=5000", "--dump-dom",
    "--user-data-dir=" + join(outDir, "profile"), pathToFileURL(html).href + "#/intune/devices/all",
  ], { encoding: "utf8", timeout: 30000, windowsHide: true, stdio: "pipe" });
  if (!dom.includes('data-result="passed"')) {
    throw new Error(dom.match(/data-error="([^"]+)"/)?.[1] || "Device preview failed to render.");
  }
  console.log("Device list and button styles passed in both themes and densities.");
} finally {
  rmSync(outDir, { recursive: true, force: true, maxRetries: 5 });
}
