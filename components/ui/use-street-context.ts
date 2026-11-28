"use client";

import { useEffect, useState } from "react";
import { projectsQuery, type ReportPoint } from "@/lib/impact/projects";
import { streetContextResponse, type ReadyStreetContext } from "@/lib/impact/street-context";

export type StreetContextState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "pending"; message: string }
  | { status: "ready"; data: ReadyStreetContext }
  | { status: "error"; message: string };

const retryMs = 8000;

/**
 * OpenStreetMap context for `points`. The server answers at once from its cache or bundled snapshot,
 * so this never delays the dashboard; on 202 it retries slowly while a background fetch runs.
 */
export function useStreetContext(points: readonly ReportPoint[]) {
  const query = projectsQuery(points);
  const [result, setResult] = useState<{ query: string; state: StreetContextState }>({ query: "", state: { status: "idle" } });

  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const set = (state: StreetContextState) => { if (!controller.signal.aborted) setResult({ query, state }); };
    async function load() {
      try {
        const response = await fetch(`/api/street-context?${query}`, { cache: "no-store", signal: controller.signal });
        if (!response.ok && response.status !== 202) throw new Error(`Street context lookup failed (HTTP ${response.status}).`);
        const body = streetContextResponse.parse(await response.json());
        if (body.status === "ready") {
          set({ status: "ready", data: body });
          // Pick up a background refresh once it lands.
          if (body.source.refreshing) timer = setTimeout(load, retryMs);
        } else {
          set(body);
          timer = setTimeout(load, retryMs);
        }
      } catch (problem) {
        if (!controller.signal.aborted) set({ status: "error", message: problem instanceof Error && !(problem instanceof SyntaxError) ? problem.message : "Street context could not be read." });
      }
    }
    setResult((current) => current.query === query && current.state.status === "ready" ? current : { query, state: { status: "loading" } });
    void load();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [query]);

  if (!query) return { status: "idle" } as StreetContextState;
  return result.query === query ? result.state : { status: "loading" } as StreetContextState;
}
