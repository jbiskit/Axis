import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { finishTask, getTasks, startTask, subscribeTasks, updateTaskProgress } from "../lib/tasks";
import { sourcesFor } from "../lib/reportCatalog";
import { reportReadFailure, type Category, type ReportData, type ReportSource } from "../lib/tenantReports";

export function startCheckRun(total: number, unit: "checks" | "reports" | "tenants") {
  const label = total !== 1 ? unit : unit.slice(0, -1);
  const id = startTask("tenant_insights_cmd", "Run " + total + " " + label);
  const started = Date.now();
  let processed = 0;
  let unavailable = 0;
  let stage = 0;

  function begin(message: string, initial = 0) {
    const current = ++stage;
    function update(count: number, detail = message) {
      if (current !== stage) return;
      // Keep the last item pending through any fallback reads and result processing.
      const done = Math.min(processed + count, total - 1);
      updateTaskProgress(id, done + " / " + total + " " + label + " · " + detail, Math.floor(done * 100 / total));
    }
    update(initial);
    return update;
  }
  function complete(count: number, failed = 0) {
    stage++;
    processed += count;
    unavailable += failed;
  }
  function reports(names: Category[], retry = false) {
    return evidence(names.map(name => ({ name, needs: sourcesFor([name]) })), retry);
  }
  function evidence(checks: { name: string; needs: ReportSource[] }[], retry = false) {
    const update = begin(retry ? "Trying another connection" : "Reading report evidence");
    const sources = [...new Set(checks.flatMap(c => c.needs))];
    const received = new Set<ReportSource>();
    return (source: ReportSource) => {
      if (!sources.includes(source) || received.has(source)) return;
      received.add(source);
      const pending = checks.filter(c => c.needs.some(s => !received.has(s)));
      const detail = pending.length === 0 ? "Preparing results" : pending.length === 1 && checks.length > 1 ? "Waiting for " + pending[0].name :
        received.size + " / " + sources.length + " sources processed";
      update(checks.length - Math.max(1, pending.length), detail);
    };
  }
  function completeReports(names: Category[], data: ReportData | { error: string }, mailbox = data) {
    complete(names.length, names.filter(name => reportReadFailure(name, name === "Mailbox capacity" ? mailbox : data)).length);
  }
  function finish() {
    stage++;
    const message = processed + " / " + total + " " + label + " processed" +
      (unavailable ? " · " + unavailable + " unavailable" : "");
    finishTask(id, processed < total ? "cancelled" : unavailable === total ? "failed" : "done", message);
    return message;
  }
  return { id, started, begin, reports, evidence, complete, completeReports, finish };
}

export type CheckRun = ReturnType<typeof startCheckRun>;

export function CheckProgress({ run, title, children }: { run: CheckRun; title: string; children?: ReactNode }) {
  const task = useSyncExternalStore(subscribeTasks, getTasks, getTasks).find(t => t.id === run.id);
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - run.started) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [run]);
  const percent = task?.percent ?? 0;
  return <div className="check-progress">
    <strong>{title}</strong>
    <progress aria-label={title} value={percent} max={100} />
    <b>{percent}%</b>
    <span role="status">{task?.message || "Preparing checks"}</span>
    <span className="muted" aria-label="Elapsed time">{Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, "0")}</span>
    {children}
  </div>;
}
