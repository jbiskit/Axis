import { useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import Markdown, { defaultUrlTransform, type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { chatKeyStatus, chatSend, openExternalUrl, type ChatMessage } from "../lib/tauri";
import { hrefWithParam, navigate } from "../lib/route";
import { CHAT_SOURCES, openAiSettings, useChatRevision, useTenantChat, type ChatSource } from "../lib/tenantChat";
import { ENROLLMENT_AUTOPILOT_DEVICES_PATH, ENROLLMENT_AUTOPILOT_PROFILES_PATH } from "../lib/enrollment";

type Block = Record<string, unknown>;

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

type ChatPanelProps = { onCollapse?: () => void; onPopout?: () => void };

export function ChatPanel(props: ChatPanelProps) {
  const enabled = useTenantChat();
  const revision = useChatRevision();
  if (!enabled) return <div className="device-actions">
    <span>AI is off.</span>
    <button type="button" className="axis-btn" onClick={openAiSettings}>Open AI settings</button>
  </div>;
  return <Conversation key={revision} {...props} />;
}

function Conversation({ onCollapse, onPopout }: ChatPanelProps) {
  const [source, setSource] = useState<ChatSource | null>();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void chatKeyStatus().then(found => setSource(found.source), () => setSource(null));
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

  async function send() {
    const question = draft.trim();
    if (!source || !question || busy) return;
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
        setMessages(await chatSend(next, source, requestId));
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
        <span className="muted chat-panel-note" title={source ? CHAT_SOURCES[source] : undefined}>Read-only</span>
        <span className="chat-panel-actions">
          {messages.length ? (
            <button type="button" className="axis-btn axis-btn-ghost" disabled={busy} onClick={() => setMessages([])}>
              New chat
            </button>
          ) : null}
          {source && <button type="button" className="axis-btn axis-btn-ghost" onClick={openAiSettings}>AI settings</button>}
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

      <div className="chat-log">
        {source === undefined ? <p className="muted" role="status">Checking connection…</p> : !source ? (
          <div className="stack">
            <p>Choose a connection for Tenant chat in AI settings.</p>
            <div><button type="button" className="axis-btn axis-btn-primary" onClick={openAiSettings}>Open AI settings</button></div>
          </div>
        ) : <>
          {messages.length === 0 && <p className="muted">Ask about the signed-in tenant, e.g. “Which compliance policies have the most failing devices?”</p>}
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
        </>}
      </div>

      {error ? <p className="chat-error" role="alert">{error}</p> : null}

      {source ? (
        <form
          className="chat-compose"
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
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
