"use client";

import { useEffect, useState } from "react";
import { projectsQuery, projectsResponse, type ReadyProjects, type ReportPoint } from "@/lib/impact/projects";

export type ProjectsState =
  | { status: "idle" }
  | { status: "indexing"; done: number; total: number }
  | { status: "loading" }
  | { status: "ready"; data: ReadyProjects }
  | { status: "error"; message: string };

const retryMs = 3000;

/**
 * Loads ЦАИС ЕОП records matched to the streets of `points` while `enabled`. The server builds its
 * index on first use and answers 202 with progress meanwhile, so this polls until it is ready.
 */
export function useStreetProjects(points: readonly ReportPoint[], enabled: boolean) {
  const query = projectsQuery(points);
  const [result, setResult] = useState<{ query: string; state: ProjectsState }>({ query: "", state: { status: "idle" } });
  const active = enabled && points.length > 0;

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const set = (state: ProjectsState) => { if (!controller.signal.aborted) setResult({ query, state }); };
    async function load() {
      try {
        const response = await fetch(`/api/projects?${query}`, { cache: "no-store", signal: controller.signal });
        if (!response.ok && response.status !== 202) throw new Error(`Public project lookup failed (HTTP ${response.status}).`);
        const body = projectsResponse.parse(await response.json());
        if (body.status === "indexing") {
          set(body);
          timer = setTimeout(load, retryMs);
        } else set({ status: "ready", data: body });
      } catch (problem) {
        if (controller.signal.aborted) return;
        set({ status: "error", message: problem instanceof Error && !(problem instanceof SyntaxError) ? problem.message : "Public project data could not be read." });
      }
    }
    setResult((current) => current.query === query && current.state.status === "ready" ? current : { query, state: { status: "loading" } });
    void load();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [active, query]);

  if (!active) return { status: "idle" } as ProjectsState;
  return result.query === query ? result.state : { status: "loading" } as ProjectsState;
}
