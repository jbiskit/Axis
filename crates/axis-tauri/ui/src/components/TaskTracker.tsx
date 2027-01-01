import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { dismissFinishedTasks, getTasks, subscribeTasks } from "../lib/tasks";

export function TaskTracker() {
  const tasks = useSyncExternalStore(subscribeTasks, getTasks, getTasks);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const active = tasks.filter((task) => task.status === "running");
  const running = active.length > 0;
  const single = active.length === 1 ? active[0] : null;
  const percent = single?.upload
    ? Math.round((single.upload.step * 100 + (single.percent ?? 0)) / single.upload.total)
    : single?.percent;
  const summary = percent != null ? `${percent}%` : `${active.length} running`;
  const failed = tasks.some((task) => task.status === "failed");
  const finished = tasks.some((task) => task.status !== "running");

  useEffect(() => {
    if (!open) return;
    function onPointer(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    window.addEventListener("mousedown", onPointer);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onPointer);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="task-tracker" ref={rootRef}>
      <button
        type="button"
        className={`task-tracker-toggle${running ? " is-running" : ""}${failed && !running ? " is-failed" : ""}`}
        aria-expanded={open}
        aria-label={running ? `Tasks, ${summary}` : failed ? "Tasks, failures" : "Tasks"}
        onClick={() => setOpen((current) => !current)}
      >
        <span>Tasks</span>
        {running ? <span className="tabular">{summary}</span> : null}
      </button>
      {open ? (
        <div className="task-tracker-panel" role="region" aria-label="Tasks">
          {tasks.length === 0 ? (
            <p className="muted">No tasks this session.</p>
          ) : (
            <ul>
              {tasks.map((task) => (
                <li key={task.id} className={`is-${task.status}`}>
                  <div className="task-tracker-row">
                    <span className="task-tracker-label" title={task.label}>{task.label}</span>
                    <span className="tabular task-tracker-pct">
                      {task.status === "running" && task.percent != null
                        ? `${task.percent}%`
                        : task.status}
                    </span>
                  </div>
                  {task.status === "running" && task.percent != null && (
                    <div className="task-tracker-track" aria-hidden="true">
                      <span style={{ width: `${Math.min(task.percent, 100)}%` }} />
                    </div>
                  )}
                  {task.message && <p className="muted">{task.message}</p>}
                </li>
              ))}
            </ul>
          )}
          {finished ? (
            <button type="button" className="axis-btn axis-btn-ghost" onClick={dismissFinishedTasks}>
              Clear finished
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
