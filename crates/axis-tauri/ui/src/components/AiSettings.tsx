import { useEffect, useState, type ReactNode } from "react";
import { chatKeyClear, chatKeySet, chatKeyStatus, openExternalUrl, savedAiConnections } from "../lib/tauri";
import {
  CHAT_SOURCES, chatFamily, chatModelKey, EFFORT_KEY, selectChatSource, selectedChatSource,
  type ChatSource, type SavedConnection,
} from "../lib/tenantChat";
import { parseHash } from "../lib/route";
import { Panel, PanelHead } from "./ui/PageChrome";

const CONNECTIONS = { ...CHAT_SOURCES, openai: "OpenAI API key" };
type Connection = keyof typeof CONNECTIONS;
type Status = { saved: SavedConnection[]; active: ChatSource | null; problem: string | null };

function defaultChatSource(saved: SavedConnection[]): ChatSource | null {
  for (const source of saved) if (source !== "openai") return source;
  return null;
}

export function AiSettings({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [editing, setEditing] = useState<Connection | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);

  const loaded = !!status || !!error;
  useEffect(() => {
    if (loaded && parseHash().search.get("section") === "ai") document.getElementById("ai-settings")?.scrollIntoView();
  }, [loaded]);

  useEffect(() => {
    let current = true;
    async function load() {
      const saved = await savedAiConnections();
      if (!current) return;
      const preferred = selectedChatSource();
      const selected = preferred ?? defaultChatSource(saved);
      // Keep the controls usable even when a CLI session has expired or is slow to respond.
      setStatus({ saved, active: selected, problem: null });
      if (!enabled) return;
      const check = await chatKeyStatus(preferred);
      if (current) setStatus({
        saved, active: check.source ?? selected, problem: selected ? check.problem : null,
      });
    }
    void load().catch(err => { if (current) setError(String(err)); });
    return () => { current = false; };
  }, [revision, enabled]);

  function edit(source: Connection | null) {
    setEditing(source);
    setError("");
  }

  async function change(source: Connection, action: "save" | "use" | "remove", key = "", region = "") {
    if (!status || busy) return;
    if (action === "remove") {
      const fallback = defaultChatSource(status.saved.filter(item => item !== source));
      const effect = source === "openai" ? " Explanations will use the Tenant chat connection."
        : source !== status.active ? ""
        : fallback ? ` New chats will use ${CHAT_SOURCES[fallback]}.`
        : " Axis will check for an Anthropic CLI sign-in.";
      if (!window.confirm(`Remove the saved ${CONNECTIONS[source]} from Axis on this device?${effect}`)) return;
    }
    setBusy(true);
    setError("");
    try {
      if (action === "remove" && source !== "ant") {
        await chatKeyClear(source);
        if (source === status.active) selectChatSource(null);
      } else {
        if (action === "save" && source !== "ant") {
          await chatKeySet(key, source, region);
        } else if (source !== "openai") {
          const check = await chatKeyStatus(source);
          if (!check.source) throw new Error(check.problem || "Sign-in unavailable.");
        }
        if (source !== "openai" && (action === "save" || source !== status.active || status.problem)) selectChatSource(source);
      }
      setEditing(null);
      setRevision(value => value + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const openai = status?.saved.includes("openai");
  return <div id="ai-settings">
    <Panel padded>
      <PanelHead title="AI" hint="Applies to every tenant on this device." />
      {children}
      <div className="ai-connections">
        <div className="ai-connections-heading">
          <strong>Connections</strong>
          <small className="muted">Axis stores keys in the OS keychain. Switching chat connections starts a new conversation.</small>
        </div>
        {!status && !error && <small role="status">Reading saved connections…</small>}
        {status && (Object.keys(CONNECTIONS) as Connection[]).map(source => {
          const active = status.active === source;
          const saved = source !== "ant" && status.saved.includes(source);
          const usingOpenAi = source === "openai" && saved;
          const name = CONNECTIONS[source];
          const label = active ? (status.problem ? "Check sign-in" : openai ? "Tenant chat" : "Tenant chat · Explain policy")
            : usingOpenAi ? "Explain policy · GPT-6 Luna" : saved ? "Saved" : source === "openai" ? "Explain policy only" : "";
          const action = source === "ant" ? "Sign-in options" : source === "aws" ? (saved ? "Change profile" : "Add profile")
            : saved ? "Replace key" : "Add key";
          return <div className="ai-connection" role="group" aria-label={name} key={source}>
            <div className="ai-connection-line">
              <span>{name}</span>
              <small className={active || usingOpenAi ? "ai-usage" : "muted"}>{label}</small>
              <div className="device-actions">
                {saved && source !== "openai" && (!active || status.problem || source === "aws") &&
                  <button type="button" disabled={busy} className="axis-btn" onClick={() => void change(source, "use")}>
                    {active ? "Check again" : "Use for chat"}
                  </button>}
                {editing !== source && <button type="button" className="axis-btn" disabled={busy}
                  onClick={() => edit(source)}>{action}</button>}
                {saved && <button type="button" className="axis-btn axis-btn-ghost" disabled={busy}
                  onClick={() => void change(source, "remove")}>Remove</button>}
              </div>
            </div>
            {editing === source && <ConnectionForm source={source} busy={busy} cancel={() => edit(null)}
              save={(key, region) => void change(source, source === "ant" ? "use" : "save", key, region)} />}
            {active && status.problem && <small className="muted">{status.problem}</small>}
          </div>;
        })}
      </div>
      {error && <div className="device-actions" role="alert">
        <span className="chat-error">{error}</span>
        {!status && <button type="button" className="axis-btn" onClick={() => { setError(""); setRevision(value => value + 1); }}>Retry</button>}
      </div>}
      {status?.active && <ModelSettings key={chatFamily(status.active)} family={chatFamily(status.active)} />}
    </Panel>
  </div>;
}

function ConnectionForm({ source, busy, cancel, save }: {
  source: Connection; busy: boolean; cancel: () => void; save: (key: string, region: string) => void;
}) {
  const [key, setKey] = useState("");
  const [region, setRegion] = useState(source === "aws" ? "" : "us-east-1");
  const cli = source === "ant";
  const profile = source === "aws";
  const needsRegion = source === "bedrock" && !key.trim().startsWith("bedrock-api-key-");
  return <form className="ai-connection-form" onSubmit={event => {
    event.preventDefault();
    save(key.trim(), region.trim());
  }}>
    {cli && <small>Run <code>ant auth login</code> in a terminal, then check your sign-in here.</small>}
    {profile && <small>Use an AWS CLI profile. For SSO, run <code>aws sso login --profile PROFILE</code> first. Axis saves only the profile name and region.</small>}
    {source === "openai" && <small>
      <button type="button" className="axis-link" onClick={() => void openExternalUrl("https://platform.openai.com/api-keys")}>Get an OpenAI API key</button>
      {" · "}Remove the key to use the Tenant chat connection for explanations again.
    </small>}
    {!cli && <label>{profile ? "AWS profile" : CONNECTIONS[source]}
      <input type={profile ? "text" : "password"} className="axis-input" value={key} autoComplete="off" spellCheck={false}
        placeholder={profile ? "default" : undefined} disabled={busy} onChange={event => setKey(event.target.value)} />
    </label>}
    {(profile || needsRegion) && <label>AWS region
      <input className="axis-input" value={region} disabled={busy} placeholder={profile ? "Use profile region" : "us-east-1"}
        onChange={event => setRegion(event.target.value)} />
    </label>}
    <div className="device-actions">
      <button type="submit" className="axis-btn axis-btn-primary" disabled={busy || (!cli && !key.trim()) || (needsRegion && !region.trim())}>
        {busy ? "Working…" : cli ? "Check and use" : profile ? "Use profile" : "Save and use"}
      </button>
      <button type="button" className="axis-btn" disabled={busy} onClick={cancel}>Cancel</button>
    </div>
  </form>;
}

// The dropdown's list; "Other…" takes any model ID. On Bedrock, geo-prefixed inference profiles (au., global., …)
// go to bedrock-runtime and need a matching region (au. = ap-southeast-2); plain anthropic.… IDs go to Mantle.
const MODEL_SUGGESTIONS: Record<"anthropic" | "bedrock", string[]> = {
  anthropic: ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-fable-5-2"],
  bedrock: [
    "anthropic.claude-opus-5-5",
    "anthropic.claude-sonnet-5-5",
    "anthropic.claude-haiku-5-5",
    "au.anthropic.claude-opus-5-5",
    "au.anthropic.claude-sonnet-5-5",
    "au.anthropic.claude-haiku-5-5",
    "global.anthropic.claude-opus-5-5",
    "global.anthropic.claude-sonnet-5-5",
    "global.anthropic.claude-haiku-5-5",
    "us.anthropic.claude-opus-5-5",
    "eu.anthropic.claude-opus-5-5",
    "jp.anthropic.claude-opus-5-5",
  ],
};
const OTHER = "__other";
// Empty = the model's own default (medium on Opus 5.5 and Haiku 5.5, high on Sonnet 5.5). Haiku 4.5 rejects effort.
const EFFORTS = ["", "low", "medium", "high", "xhigh", "max"];

function ModelSettings({ family }: { family: "anthropic" | "bedrock" }) {
  const options = MODEL_SUGGESTIONS[family];
  const [model, setModel] = useState(() => localStorage.getItem(chatModelKey(family)) || options[0]);
  const [effort, setEffort] = useState(() => localStorage.getItem(EFFORT_KEY) || "");
  const [typingOther, setTypingOther] = useState(!options.includes(model));
  function chooseModel(next: string) {
    setModel(next);
    localStorage.setItem(chatModelKey(family), next.trim());
  }
  return <div className="ai-model">
    <label>Chat model
      <select className="axis-input" value={typingOther ? OTHER : model} onChange={event => {
        const next = event.target.value;
        setTypingOther(next === OTHER);
        if (next !== OTHER) chooseModel(next);
      }}>
        {options.map(id => <option key={id} value={id}>{id}</option>)}
        <option value={OTHER}>Other…</option>
      </select>
    </label>
    {typingOther && <label>Model ID<input className="axis-input" value={model} spellCheck={false}
      onChange={event => chooseModel(event.target.value)} /></label>}
    <label>Chat effort
      <select className="axis-input" value={effort} onChange={event => {
        setEffort(event.target.value);
        localStorage.setItem(EFFORT_KEY, event.target.value);
      }}>
        {EFFORTS.map(level => <option key={level} value={level}>{level || "Default"}</option>)}
      </select>
    </label>
  </div>;
}
