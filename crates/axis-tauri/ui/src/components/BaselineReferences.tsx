import type { Baseline } from "../lib/axisCore";
import { openExternalUrl } from "../lib/tauri";

export function BaselineReferences({ baseline }: { baseline: Pick<Baseline, "references"> }) {
  return <span className="baseline-references">{baseline.references.map(ref =>
    <a key={ref.url} href={ref.url} target="_blank" rel="noopener noreferrer" onClick={event => {
      event.preventDefault();
      void openExternalUrl(ref.url);
    }}>{ref.title} · {ref.revision}</a>
  )}</span>;
}
