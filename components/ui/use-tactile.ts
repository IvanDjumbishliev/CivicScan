"use client";

import { useEffect, useState } from "react";
import { tactileResponse, type TactileSighting } from "@/lib/analysis/tactile";
import { api } from "@/lib/contracts/client";

/** Tactile paving sightings from both modes for the yellow map layer. Failures leave the layer empty. */
export function useTactile() {
  const [sightings, setSightings] = useState<TactileSighting[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    Promise.all((["live", "demo"] as const).map((mode) =>
      api(`/api/tactile?mode=${mode}`, tactileResponse, { signal: controller.signal }).then((result) => result.sightings).catch(() => [] as TactileSighting[]),
    )).then((lists) => { if (!controller.signal.aborted) setSightings(lists.flat()); });
    return () => controller.abort();
  }, []);
  return sightings;
}
