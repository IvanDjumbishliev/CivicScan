"use client";

import { useEffect, useState } from "react";
import { loadProjects, type ProjectLoadResult } from "@/lib/impact/projects";

/** Loads EU / public projects the first time the layer is enabled, then keeps the result. */
export function useProjects(enabled: boolean) {
  const [result, setResult] = useState<ProjectLoadResult | null>(null);
  const wanted = enabled && !result;
  useEffect(() => {
    if (!wanted) return;
    const controller = new AbortController();
    loadProjects({ signal: controller.signal }).then((loaded) => {
      if (!controller.signal.aborted) setResult(loaded);
    }).catch(() => {
      // Only an abort reaches here; loadProjects falls back to the sample otherwise.
    });
    return () => controller.abort();
  }, [wanted]);
  return { result, loading: wanted };
}
