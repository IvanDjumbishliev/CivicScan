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
