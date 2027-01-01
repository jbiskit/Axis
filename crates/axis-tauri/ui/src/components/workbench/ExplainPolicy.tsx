import { useId, useRef, useState } from "react";
import Markdown from "react-markdown";
import { canAssessPolicy, policyAssessment } from "../../lib/policyAssessment";
import { explainPolicy, type PolicyExplanation } from "../../lib/tauri";
import { openAiSettings, useTenantChat } from "../../lib/tenantChat";
import type { GraphObjectDetail } from "../../types/inventory";
import { CloseButton } from "../ui/CloseButton";

type Review = { state: "loading" } | { state: "ready"; result: PolicyExplanation } | { state: "error"; message: string };

export function ExplainPolicy({ detail }: { detail: GraphObjectDetail }) {
  const enabled = useTenantChat();
  const label = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [review, setReview] = useState<Review | null>(null);
  if (!canAssessPolicy(detail.kind)) return null;

  async function explain() {
    if (!dialog.current?.open) dialog.current?.showModal();
    if (!enabled || review?.state === "loading") return;
    const pending = { state: "loading" } as const;
    setReview(pending);
    // Ignore replies after the dialog was closed or another request started.
    const finish = (next: Review) => setReview(current => current === pending ? next : current);
    try {
      finish({ state: "ready", result: await explainPolicy(policyAssessment(detail)) });
    } catch (error) {
      finish({ state: "error", message: String(error) });
    }
  }

  return <>
    <button type="button" className="axis-btn" aria-haspopup="dialog" onClick={explain}
      title="Send a filtered summary of the last loaded settings to your configured provider">Explain policy</button>
    <dialog className="axis-modal policy-assessment" aria-labelledby={label} ref={dialog} closedby="any" onClose={() => setReview(null)}>
      <header>
        <div>
          <p className="axis-kicker">Policy explanation</p>
          <h2 id={label}>{detail.title}</h2>
        </div>
        <CloseButton onClick={() => dialog.current?.close()} />
      </header>
      <div className="policy-explanation" aria-live="polite">
        {!enabled || !review || review.state === "error" ? <>
          {!enabled ? <p>Turn on AI in Axis settings to enable policy explanations.</p>
            : review?.state === "error" && <p role="alert">{review.message}</p>}
          <div className="device-actions">
            {enabled && <button type="button" className="axis-btn" onClick={explain}>Retry</button>}
            <button type="button" className="axis-btn" onClick={() => {
              dialog.current?.close();
              openAiSettings();
            }}>Open AI settings</button>
          </div>
        </> : review.state === "loading" ? (
          <p role="status">Explaining the loaded policy…</p>
        ) : <>
          <Markdown allowedElements={["p", "strong", "em", "ul", "li", "code"]} unwrapDisallowed>{review.result.text}</Markdown>
          <small className="muted">{review.result.provider} · Last loaded settings only · Unsaved changes excluded</small>
        </>}
      </div>
    </dialog>
  </>;
}
