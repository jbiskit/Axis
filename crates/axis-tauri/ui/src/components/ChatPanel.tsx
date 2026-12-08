import { useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import Markdown, { defaultUrlTransform, type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { chatKeyClear, chatKeySet, chatKeyStatus, chatSend, openExternalUrl, type ChatMessage, type ChatSource } from "../lib/tauri";
import { hrefWithParam, navigate } from "../lib/route";
import { ENROLLMENT_AUTOPILOT_DEVICES_PATH, ENROLLMENT_AUTOPILOT_PROFILES_PATH } from "../lib/enrollment";

type Block = Record<string, unknown>;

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
const DEFAULT_MODEL = { anthropic: "claude-opus-5-5", bedrock: "anthropic.claude-opus-5-5" };
const OTHER = "__other";
// Empty = the model's own default (medium on Opus 5.5 and Haiku 5.5, high on Sonnet 5.5). Haiku 4.5 rejects effort.
const EFFORTS = ["", "low", "medium", "high", "xhigh", "max"];
const EFFORT_KEY = "axis.chat.effort";
const modelKey = (family: "anthropic" | "bedrock") => `axis.chat.model.${family}`;

// `axis://{graph collection}/{id}` links from the model open the object in Axis. Same pages and params as global
// search; the system prompt lists these collections, and others stay plain text.
const AXIS_LINKS: Record<string, [path: string, param: string]> = {
  "deviceManagement/managedDevices": ["/intune/devices/all", "device"],
  "deviceManagement/configurationPolicies": ["/intune/policies/settings-catalog", "policy"],
  "deviceManagement/deviceCompliancePolicies": ["/intune/policies/compliance", "policy"],
  "deviceAppManagement/mobileApps": ["/intune/apps/tenant", "app"],
  "deviceAppManagement/managedAppPolicies": ["/intune/apps/protection", "policy"],
  "deviceManagement/deviceManagementScripts": ["/intune/devices/scripts", "script"],
  "deviceManagement/deviceHealthScripts": ["/intune/devices/scripts", "script"],
  "deviceManagement/windowsAutopilotDeviceIdentities": [ENROLLMENT_AUTOPILOT_DEVICES_PATH, "device"],
  "deviceManagement/windowsAutopilotDeploymentProfiles": [ENROLLMENT_AUTOPILOT_PROFILES_PATH, "profile"],
};

function axisHref(link: string): string | null {
  const target = link.replace(/^axis:\/+/, "").replace(/^(beta|v1\.0)\//, "");
  const split = target.lastIndexOf("/");
  const route = AXIS_LINKS[target.slice(0, split)];
  const id = target.slice(split + 1);
  return route && id ? hrefWithParam(route[0], new URLSearchParams(), route[1], id) : null;
}

// Answers are Markdown (tables, lists). react-markdown renders no raw HTML; links open in the system browser
// so a click never navigates the Axis window away.
const MARKDOWN_COMPONENTS: Components = {
  a: ({ href, children }) => {
    const inAxis = href?.startsWith("axis://") ? axisHref(href) : null;
    if (href?.startsWith("axis://") && !inAxis) return <>{children}</>; // no Axis page for it
    return (
      <a
        href={inAxis ?? href}
        title={inAxis ? "Open in Axis" : href}
        onClick={(event) => {
          event.preventDefault();
          if (inAxis) navigate(inAxis);
          else if (href && /^https?:\/\//.test(href)) void openExternalUrl(href);
        }}
      >
        {children}
      </a>
    );
  },
};
// react-markdown drops unknown URL schemes by default; keep axis:// and let it vet the rest.
const urlTransform = (url: string) => (url.startsWith("axis://") ? url : defaultUrlTransform(url));

/** Tenant chat: Claude (Anthropic or Amazon Bedrock) with Axis's read-only tools. Shows every tool call with its input and result. */
export function ChatPanel({ onCollapse, onPopout }: { onCollapse?: () => void; onPopout?: () => void }) {
  // "none" = no saved key and no `ant auth login` sign-in; null while checking.
  const [source, setSource] = useState<ChatSource | "none" | null>(null);
  // Shows the sign-in form while a method already works, to add or switch to another.
  const [choosing, setChoosing] = useState(false);
  const [provider, setProvider] = useState<"anthropic" | "bedrock" | "aws">("anthropic");
  const [region, setRegion] = useState("us-east-1");
  const [keyDraft, setKeyDraft] = useState("");
  // Short-term Bedrock keys are a pre-signed URL that names the region; Axis reads it from the key.
  const shortTermKey = provider === "bedrock" && keyDraft.trim().startsWith("bedrock-api-key-");
  const family = source === "bedrock" || source === "aws" ? "bedrock" : "anthropic";
  const [model, setModel] = useState(() => localStorage.getItem(modelKey("anthropic")) ?? DEFAULT_MODEL.anthropic);
  useEffect(() => {
    setModel(localStorage.getItem(modelKey(family)) ?? DEFAULT_MODEL[family]);
  }, [family]);
  const [effort, setEffort] = useState(() => localStorage.getItem(EFFORT_KEY) ?? "");
  const [typingOther, setTypingOther] = useState(false);
  const listed = MODEL_SUGGESTIONS[family].includes(model.trim());
  const chooseModel = (next: string) => {
    setModel(next);
    localStorage.setItem(modelKey(family), next.trim());
  };
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const [problem, setProblem] = useState<string | null>(null);
  const checkSource = () =>
    chatKeyStatus().then(
      (found) => {
        setSource(found.source ?? "none");
        setProblem(found.problem);
      },
      (err) => {
        setSource("none");
        setProblem(String(err));
      },
    );
  useEffect(() => {
    void checkSource();
  }, []);
  // Braces matter: scrollIntoView returns a Promise in current WebView2, and React would call it as cleanup.
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages, busy]);

  const results = new Map<string, Block>();
  for (const message of messages) {
    if (message.role === "user" && Array.isArray(message.content)) {
      for (const block of message.content) if (block.type === "tool_result") results.set(String(block.tool_use_id), block);
    }
  }

  async function saveKey() {
    setError(null);
    try {
      await chatKeySet(keyDraft, provider, region);
      setKeyDraft("");
      setChoosing(false);
      await checkSource(); // a saved key or profile can still be outranked by one saved earlier
    } catch (err) {
      setError(String(err));
    }
  }

  async function removeKey(saved: ChatSource) {
    await chatKeyClear(saved).catch((err) => setError(String(err)));
    await checkSource(); // falls back to the next saved key or the `ant` sign-in
  }

  async function send() {
    const question = draft.trim();
    if (!question || busy) return;
    const next: ChatMessage[] = [...messages, { role: "user", content: question }];
    setMessages(next);
    setDraft("");
    setBusy(true);
    setError(null);
    try {
      // Tool rounds arrive as `chat-progress` events, so calls show up while they run.
      const requestId = crypto.randomUUID();
      const unlisten = await listen<{ requestId: string; messages: ChatMessage[] }>("chat-progress", (event) => {
        if (event.payload.requestId === requestId) setMessages(event.payload.messages);
      });
      try {
        setMessages(await chatSend(next, model.trim() || DEFAULT_MODEL[family], effort, requestId));
      } finally {
        unlisten();
      }
    } catch (err) {
      setMessages(messages); // the API needs alternating turns, so a failed question is dropped
      setDraft(question);
      setError(String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="chat-panel" aria-label="Tenant chat">
      <header className="chat-panel-head">
        <strong>Tenant chat</strong>
        <span className="muted chat-panel-note">
          Read-only{source === "ant" ? " · ant sign-in" : source === "key" ? " · Anthropic key" : source === "bedrock" ? " · Bedrock" : source === "aws" ? " · Bedrock (AWS profile)" : ""}
        </span>
        <span className="chat-panel-actions">
          {messages.length ? (
            <button type="button" className="axis-btn axis-btn-ghost" disabled={busy} onClick={() => setMessages([])}>
              New chat
            </button>
          ) : null}
          {source && source !== "none" && !choosing ? (
            <button type="button" className="axis-btn axis-btn-ghost" title="Add or switch to another sign-in method" onClick={() => setChoosing(true)}>
              Change sign-in
            </button>
          ) : null}
          {source === "key" || source === "bedrock" || source === "aws" ? (
            <button type="button" className="axis-btn axis-btn-ghost" title="Remove this from the OS keychain" onClick={() => void removeKey(source)}>
              {source === "aws" ? "Remove profile" : "Remove key"}
            </button>
          ) : null}
          {onPopout ? (
            <button type="button" className="axis-btn axis-btn-ghost axis-btn-icon" aria-label="Pop out chat" title="Pop out" onClick={onPopout}>
              <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
              </svg>
            </button>
          ) : null}
          {onCollapse ? (
            <button type="button" className="axis-btn axis-btn-ghost axis-btn-icon" aria-label="Collapse chat" title="Collapse" onClick={onCollapse}>
              <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M9 6l6 6-6 6" />
              </svg>
            </button>
          ) : null}
        </span>
      </header>

      {source === "none" || choosing ? (
        <form
          className="chat-key-form"
          onSubmit={(event) => {
            event.preventDefault();
            void saveKey();
          }}
        >
          {choosing ? (
            <>
              <p className="muted">
                Axis uses the first of these it has: an Anthropic API key, a Bedrock API key, an AWS profile, then the <code>ant auth login</code> sign-in. Saving one here takes over from the{" "}
                <code>ant</code> sign-in; remove it again to go back.
              </p>
              <button type="button" className="axis-btn axis-btn-ghost" onClick={() => setChoosing(false)}>
                Cancel
              </button>
            </>
          ) : null}
          <label htmlFor="chat-provider">Claude through</label>
          <select id="chat-provider" value={provider} onChange={(event) => {
              const next = event.target.value as "anthropic" | "bedrock" | "aws";
              setProvider(next);
              setKeyDraft("");
              setRegion(next === "aws" ? "" : "us-east-1"); // empty = the profile's own region
            }}
          >
            <option value="anthropic">Anthropic API</option>
            <option value="bedrock">Amazon Bedrock (API key)</option>
            <option value="aws">Amazon Bedrock (AWS profile / SSO)</option>
          </select>
          {provider === "aws" ? (
            <>
              <label htmlFor="chat-profile">AWS profile</label>
              <input id="chat-profile" value={keyDraft} onChange={(event) => setKeyDraft(event.target.value)} placeholder="default" autoComplete="off" />
              <label htmlFor="chat-region">AWS region</label>
              <input id="chat-region" value={region} onChange={(event) => setRegion(event.target.value)} placeholder="Empty = the profile's region" />
              <p className="muted">
                A profile from <code>~/.aws/config</code>. For each question Axis gets the profile's keys from the AWS CLI v2 (<code>aws configure export-credentials</code>) and stores only the
                profile name and region. For SSO profiles, run <code>aws sso login --profile …</code> first, and again when the session expires. Questions and the tenant data the tools read are
                sent to Amazon Bedrock.
              </p>
              <button type="submit" className="axis-btn axis-btn-primary" disabled={!keyDraft.trim()}>
                Use profile
              </button>
              <button type="button" className="axis-btn axis-btn-ghost" title="Forget a saved AWS profile, such as one whose sign-in no longer works" onClick={() => void removeKey("aws")}>
                Forget saved profile
              </button>
            </>
          ) : null}
          {provider === "bedrock" && !shortTermKey ? (
            <>
              <label htmlFor="chat-region">AWS region</label>
              <input id="chat-region" value={region} onChange={(event) => setRegion(event.target.value)} placeholder="us-east-1" />
              <p className="muted">Long-term keys (ABSK…) work in any region, so pick the one to call. Short-term keys carry their own region.</p>
            </>
          ) : null}
          {provider !== "aws" ? (
            <>
              <label htmlFor="chat-key">{provider === "bedrock" ? "Bedrock API key" : "Anthropic API key"}</label>
              <p className="muted">
                Stored in the OS keychain. Questions and the tenant data the tools read are sent to {provider === "bedrock" ? "Amazon Bedrock" : "Anthropic"}.
              </p>
              <input id="chat-key" type="password" autoComplete="off" value={keyDraft} onChange={(event) => setKeyDraft(event.target.value)} />
              <button type="submit" className="axis-btn axis-btn-primary" disabled={!keyDraft.trim() || (provider === "bedrock" && !shortTermKey && !region.trim())}>
                Save key
              </button>
            </>
          ) : null}
          <p className="muted">
            No key? Sign in to an Anthropic Console account instead: run <code>ant auth login</code> in a terminal, then check again.
          </p>
          <button type="button" className="axis-btn axis-btn-ghost" onClick={() => void checkSource()}>
            Check again
          </button>
          {problem ? <p className="muted">{problem}</p> : null}
        </form>
      ) : (
        <div className="chat-log">
          {messages.length === 0 ? <p className="muted">Ask about the signed-in tenant, e.g. “Which compliance policies have the most failing devices?”</p> : null}
          {messages.map((message, index) =>
            typeof message.content === "string" ? (
              <div key={index} className={`chat-msg is-${message.role}`}>
                {message.content}
              </div>
            ) : message.role === "assistant" ? (
              message.content.map((block, blockIndex) =>
                block.type === "text" ? (
                  <div key={`${index}-${blockIndex}`} className="chat-msg is-assistant chat-markdown">
                    <Markdown remarkPlugins={[remarkGfm]} components={MARKDOWN_COMPONENTS} urlTransform={urlTransform}>
                      {String(block.text)}
                    </Markdown>
                  </div>
                ) : block.type === "tool_use" ? (
                  <ToolCall key={`${index}-${blockIndex}`} call={block} result={results.get(String(block.id))} />
                ) : null,
              )
            ) : (
              // The user's question comes back from Rust as a text block; tool results are shown under their call.
              message.content
                .filter((block) => block.type === "text")
                .map((block, blockIndex) => (
                  <div key={`${index}-${blockIndex}`} className="chat-msg is-user">
                    {String(block.text)}
                  </div>
                ))
            ),
          )}
          {busy ? <p className="muted chat-busy">Working…</p> : null}
          <div ref={endRef} />
        </div>
      )}

      {error ? <p className="chat-error" role="alert">{error}</p> : null}

      {source === "key" || source === "bedrock" || source === "aws" || source === "ant" ? (
        <form
          className="chat-compose"
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          <div className="chat-model">
            <label htmlFor="chat-model">Model</label>
            <select
              id="chat-model"
              value={listed && !typingOther ? model.trim() : OTHER}
              onChange={(event) => {
                const next = event.target.value;
                setTypingOther(next === OTHER);
                if (next !== OTHER) chooseModel(next);
              }}
            >
              {MODEL_SUGGESTIONS[family].map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
              <option value={OTHER}>Other…</option>
            </select>
            <label htmlFor="chat-effort">Effort</label>
            <select
              id="chat-effort"
              value={effort}
              onChange={(event) => {
                setEffort(event.target.value);
                localStorage.setItem(EFFORT_KEY, event.target.value);
              }}
            >
              {EFFORTS.map((level) => (
                <option key={level} value={level}>
                  {level || "Default"}
                </option>
              ))}
            </select>
          </div>
          {!listed || typingOther ? (
            <input
              aria-label="Model ID"
              value={model}
              spellCheck={false}
              placeholder={family === "bedrock" ? "e.g. au.anthropic.claude-sonnet-5-5" : "e.g. claude-sonnet-5"}
              onChange={(event) => chooseModel(event.target.value)}
            />
          ) : null}
          <textarea
            aria-label="Question"
            rows={3}
            value={draft}
            placeholder="Ask about this tenant…"
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                void send();
              }
            }}
          />
          <button type="submit" className="axis-btn axis-btn-primary" disabled={busy || !draft.trim()}>
            Send
          </button>
        </form>
      ) : null}
    </section>
  );
}

function ToolCall({ call, result }: { call: Block; result?: Block }) {
  const failed = result?.is_error === true;
  return (
    <details className={`chat-tool${failed ? " is-error" : ""}`}>
      <summary>
        <code>{String(call.name)}</code> <span className="muted">{summarize(call.input)}</span>
        {result ? (failed ? <span className="chat-tool-state">failed</span> : null) : <span className="chat-tool-state">running</span>}
      </summary>
      <pre>{JSON.stringify(call.input, null, 2)}</pre>
      {result ? <pre className="chat-tool-result">{String(result.content)}</pre> : null}
    </details>
  );
}

function summarize(input: unknown): string {
  if (!input || typeof input !== "object") return "";
  const values = Object.values(input as Record<string, unknown>).filter((value) => typeof value === "string") as string[];
  const text = values.join(" ");
  return text.length > 90 ? `${text.slice(0, 90)}…` : text;
}
