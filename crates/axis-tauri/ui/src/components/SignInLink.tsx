import { useState } from "react";
import { openExternalUrl } from "../lib/tauri";

export type SignInAction = "copy" | "open";
type Result = "ready" | "copied" | "opened" | "copyFailed" | "openFailed";
export type SignInLinkProps = { url: string; initial?: Result };

export async function sendSignInLink(url: string, action: SignInAction): Promise<Result> {
  try {
    if (action === "copy") {
      await navigator.clipboard.writeText(url);
      return "copied";
    }
    await openExternalUrl(url);
    return "opened";
  } catch {
    return action === "copy" ? "copyFailed" : "openFailed";
  }
}

// Reuse the original Microsoft URL, including its state and loopback port, until this flow ends.
export function SignInLink({ url, initial = "ready" }: SignInLinkProps) {
  const [result, setResult] = useState(initial);
  const [busy, setBusy] = useState(false);

  async function send(action: SignInAction) {
    setBusy(true);
    setResult(await sendSignInLink(url, action));
    setBusy(false);
  }

  return <div className="sign-in-link">
    <p role="status">
      {result === "copied" ? "Sign-in URL copied. Paste it into the browser profile for this tenant on this computer."
        : result === "opened" ? "Complete the Microsoft prompt in your browser. To use another profile, copy the URL."
        : result === "copyFailed" ? "Clipboard access failed. Select the URL below and copy it manually."
        : result === "openFailed" ? "Could not open the default browser. Copy the link into your preferred browser."
        : "Copy the URL into the browser profile for this tenant, or use your default browser."}
    </p>
    {(result === "copyFailed" || result === "openFailed") && <input className="axis-input" readOnly
      aria-label="Microsoft sign-in URL" value={url} onFocus={event => event.currentTarget.select()}
      onClick={event => event.currentTarget.select()} />}
    <div className="sign-in-link-actions">
      <button type="button" className="axis-btn axis-btn-primary" disabled={busy} onClick={() => void send("copy")}>
        {result === "copied" ? "Copy URL again" : "Copy sign-in URL"}
      </button>
      <button type="button" className="axis-btn" disabled={busy} onClick={() => void send("open")}>Open default browser</button>
    </div>
    <p className="muted">Keep Axis open on this computer. Sign-in times out after 10 minutes.</p>
  </div>;
}
