"use client";

import { useEffect, useState } from "react";
import { tactileCaptureResponse, type TactileRegion, type TactileSighting } from "@/lib/analysis/tactile";
import { api } from "@/lib/contracts/client";

const pollMs = 4000;
/** Device photos are checked in the background (one at a time, slower while Ollama is busy), so keep asking for a while. */
const maxPolls = 45;

/**
 * The latest photo with a red outline where the local YOLO model recognised tactile paving. The outline is
 * the model's segmentation (or its box if there is none), scaled to the photo. Test output: it shows where
 * paving was seen, not whether it is intact.
 */
export function TactilePhoto({ captureId }: { captureId: string }) {
  const [sighting, setSighting] = useState<TactileSighting | null>(null);
  useEffect(() => {
    let polls = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    const ask = () => {
      api(`/api/tactile?capture=${encodeURIComponent(captureId)}`, tactileCaptureResponse, { signal: controller.signal }).then((result) => {
        if (controller.signal.aborted) return;
        if (result.sighting) setSighting(result.sighting);
        else if (++polls < maxPolls) timer = setTimeout(ask, pollMs);
      }).catch(() => { if (!controller.signal.aborted && ++polls < maxPolls) timer = setTimeout(ask, pollMs); });
    };
    ask();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [captureId]);

  return <>
    <OutlinedPhoto captureId={captureId} regions={sighting?.regions ?? []} alt="Latest photo of the surface" />
    {sighting && <p role="status" className="tactile-note">
      <span aria-hidden="true" className="tactile-swatch" />Tactile paving recognised ({Math.round(sighting.confidence * 100)}%), outlined in red.
      {sighting.latitude === null ? " No GPS fix for this photo, so it is not on the map." : " Added to the yellow line on the map."}
      {" "}<small>AI test output; it does not say whether the paving is intact.</small>
    </p>}
  </>;
}

/** A stored photo with the AI's tactile paving outline drawn on it in red (scaled 0..1 to the photo). */
export function OutlinedPhoto({ captureId, regions, alt, className = "evidence-frame" }: { captureId: string; regions: readonly TactileRegion[]; alt: string; className?: string }) {
  return <div className={className}>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img alt={alt} src={`/api/captures/${captureId}`} loading="lazy" />
    {regions.length > 0 && <svg className="tactile-outline" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
      {regions.map((region, index) => region.polygon
        ? <polygon key={index} points={region.polygon.map(([x, y]) => `${x},${y}`).join(" ")} />
        : <rect key={index} x={region.box[0]} y={region.box[1]} width={region.box[2] - region.box[0]} height={region.box[3] - region.box[1]} />)}
    </svg>}
  </div>;
}
