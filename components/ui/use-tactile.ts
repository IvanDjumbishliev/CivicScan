"use client";

import { useEffect, useState } from "react";
import { tactileResponse, type TactilePath } from "@/lib/analysis/tactile";
import { api } from "@/lib/contracts/client";

export type TactileLayer = { paths: TactilePath[]; spots: [number, number][] };
const empty: TactileLayer = { paths: [], spots: [] };

/** Tactile paving runs from both modes for the yellow map layer, already snapped to footpaths by the server. Failures leave the layer empty. */
export function useTactile() {
  const [layer, setLayer] = useState<TactileLayer>(empty);
  useEffect(() => {
    const controller = new AbortController();
    Promise.all((["live", "demo"] as const).map((mode) =>
      api(`/api/tactile?mode=${mode}`, tactileResponse, { signal: controller.signal }).catch(() => ({ sightings: [], ...empty })),
    )).then((lists) => {
      if (!controller.signal.aborted) setLayer({ paths: lists.flatMap((item) => item.paths), spots: lists.flatMap((item) => item.spots) });
    });
    return () => controller.abort();
  }, []);
  return layer;
}
