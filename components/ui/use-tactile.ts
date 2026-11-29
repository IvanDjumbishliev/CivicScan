"use client";

import { useEffect, useState } from "react";
import { tactileResponse, type TactileRun, type TactileSighting } from "@/lib/analysis/tactile";
import { api } from "@/lib/contracts/client";

export type TactileLayer = { runs: TactileRun[]; sightings: TactileSighting[] };
const empty: TactileLayer = { runs: [], sightings: [] };

/** Tactile paving runs (already snapped to footpaths by the server) and their sightings, from both modes. Failures leave the layer empty. */
export function useTactile() {
  const [layer, setLayer] = useState<TactileLayer>(empty);
  useEffect(() => {
    const controller = new AbortController();
    Promise.all((["live", "demo"] as const).map((mode) =>
      api(`/api/tactile?mode=${mode}`, tactileResponse, { signal: controller.signal }).catch(() => empty),
    )).then((lists) => {
      if (!controller.signal.aborted) setLayer({ runs: lists.flatMap((item) => item.runs), sightings: lists.flatMap((item) => item.sightings) });
    });
    return () => controller.abort();
  }, []);
  return layer;
}
