import { FlaskConical } from "lucide-react";
import type { InfrastructureReport } from "@/lib/contracts";

export const syntheticLabel = "Synthetic demo";

type Provenance = Pick<InfrastructureReport, "mode" | "source">;

/**
 * Every demo-mode report is synthetic, whatever created it (seed, simulator, smoke test or a manual
 * entry in the demo workspace), so it must never read as real field research.
 */
export const isSynthetic = (report: Provenance) => report.mode === "demo" || report.source === "synthetic";

/** Visible "Synthetic demo" tag for synthetic reports; renders nothing for live field data. */
export function SyntheticTag({ report }: { report: Provenance }) {
  if (!isSynthetic(report)) return null;
  return <span className="pill synthetic"><FlaskConical size={13} aria-hidden="true" focusable="false" />{syntheticLabel}</span>;
}
