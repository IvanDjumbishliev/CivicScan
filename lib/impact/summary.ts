import type { InfrastructureReport } from "@/lib/contracts";
import { currentPriority, highPriorityThreshold } from "./index";

export type ReportSummary = {
  /** Every report in the current mode, whatever its status. */
  total: number;
  /** Reports not yet resolved (pending or reviewed). */
  open: number;
  resolved: number;
  /** Open reports whose current priority meets {@link highPriorityThreshold}. */
  highPriorityOpen: number;
  /** Open reports with critical physical severity. */
  criticalOpen: number;
};

export const isOpen = (report: Pick<InfrastructureReport, "status">) => report.status !== "resolved";

/**
 * Dashboard metrics. Active-problem metrics (high-priority and critical counts) use open reports only. "Reviewed" means a person checked the evidence; the problem is
 * still present until the report is resolved. Priority uses the current formula, not the stored score.
 */
export function summarizeReports(reports: readonly Pick<InfrastructureReport, "status" | "impact" | "assumptions" | "severity">[]): ReportSummary {
  const open = reports.filter(isOpen);
  return {
    total: reports.length,
    open: open.length,
    resolved: reports.length - open.length,
    highPriorityOpen: open.filter((report) => currentPriority(report) >= highPriorityThreshold).length,
    criticalOpen: open.filter((report) => report.severity.level === "critical").length,
  };
}
