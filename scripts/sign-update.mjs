import { createHash, createPrivateKey, createPublicKey, sign, verify } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

function localKey() {
  if (process.env.AXIS_UPDATE_KEY_FILE) return readFileSync(process.env.AXIS_UPDATE_KEY_FILE);
  if (process.platform !== "win32" || process.env.CI) return;
  const shell = join(process.env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  return execFileSync(shell, ["-NoProfile", "-NonInteractive", "-Command", String.raw`
    $ErrorActionPreference = "Stop"
    Add-Type -AssemblyName System.Security
    $file = Join-Path $HOME ".axis-release\jbiskit-Axis-ed25519.dpapi"
    $key = [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($file), $null, "CurrentUser")
    [Console]::OpenStandardOutput().Write($key, 0, $key.Length)
  `], { windowsHide: true });
}

const version = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error("Expected release version X.Y.Z");
const pinned = readFileSync(new URL("../crates/axis-tauri/src-tauri/update-public-key.txt", import.meta.url), "utf8").trim();
if (process.env.GITHUB_ACTIONS && process.env.AXIS_UPDATE_PUBLIC_KEY !== pinned) {
  throw new Error("Repository public key differs from the Axis build");
}
const pem = process.env.AXIS_UPDATE_PRIVATE_KEY || localKey();
if (!pem) throw new Error("Missing Axis update signing key");
const key = createPrivateKey(pem);
const pub = createPublicKey(key);
if (key.asymmetricKeyType !== "ed25519" || pub.export({ format: "jwk" }).x !== pinned) {
  throw new Error("Signing key does not match the embedded Axis public key");
}
const file = join(process.env.CARGO_TARGET_DIR || "target", "release", "axis.exe");
const digest = createHash("sha256").update(readFileSync(file)).digest("hex");
const message = Buffer.from(`Axis\nwindows-x86_64\n${version}\n${digest}`);
const signature = sign(null, message, key);
if (!verify(null, message, pub, signature)) throw new Error("Axis signature verification failed");
writeFileSync(file + ".sig", signature);
