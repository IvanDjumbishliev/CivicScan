"use client";

import { useEffect, useState } from "react";
import { reportsResponse, type InfrastructureReport, type Mode } from "@/lib/contracts";
import { api } from "@/lib/contracts/client";

export function useReports(mode: Mode) {
  const [reports, setReports] = useState<InfrastructureReport[]>([]);
  const [loadedMode, setLoadedMode] = useState<Mode>();
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    api(`/api/reports?mode=${mode}`, reportsResponse, { signal: controller.signal }).then((result) => {
      if (controller.signal.aborted) return;
      setReports(result.reports);
      setError("");
      setLoadedMode(mode);
    }).catch((problem: Error) => {
      if (controller.signal.aborted) return;
      setReports([]);
      setError(problem.message);
      setLoadedMode(mode);
    });
    return () => controller.abort();
  }, [mode]);
  return { reports: loadedMode === mode ? reports : [], setReports, loading: loadedMode !== mode, error: loadedMode === mode ? error : "" };
}

const newestFirst = (a: InfrastructureReport, b: InfrastructureReport) => b.createdAt.localeCompare(a.createdAt);

/**
 * Seeded demo reports and field reports in one list. Storage keeps the two modes apart and every demo
 * report keeps its "Synthetic demo" label; only the view is combined. `reload()` picks up new reports.
 */
export function useAllReports(publicDemo = false) {
  const [reports, setReports] = useState<InfrastructureReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const load = (mode: Mode) => api(`/api/reports?mode=${mode}`, reportsResponse, { signal: controller.signal }).then((result) => result.reports);
    Promise.allSettled(publicDemo ? [load("demo")] : [load("demo"), load("live")]).then((results) => {
      if (controller.signal.aborted) return;
      const ok = results.flatMap((result) => result.status === "fulfilled" ? result.value : []);
      const failed = results.find((result): result is PromiseRejectedResult => result.status === "rejected");
      setReports(ok.sort(newestFirst));
      setError(failed && !ok.length ? (failed.reason instanceof Error ? failed.reason.message : "Could not load reports.") : "");
      setLoading(false);
    });
    return () => controller.abort();
  }, [publicDemo, version]);
  return { reports, setReports, loading, error, reload: () => setVersion((value) => value + 1) };
}
