"use client";

import { useEffect, useRef, useState } from "react";
import type { Map as LeafletMap, LayerGroup, LeafletKeyboardEvent, Marker } from "leaflet";
import type { InfrastructureReport } from "@/lib/contracts";
import { barrierLabel, severityShapeSvg } from "@/components/ui/severity";
import { Schematic } from "./schematic";

// Marks the selected marker for both sighted users (white ring) and assistive technology (aria-pressed).
function markSelected(marker: Marker, active: boolean) {
  const element = marker.getElement();
  element?.classList.toggle("selected", active);
  element?.setAttribute("aria-pressed", String(active));
  marker.setZIndexOffset(active ? 1000 : 0);
}

export function ReportMap({ reports, selected, onSelect, describedBy }: { reports: InfrastructureReport[]; selected?: string; onSelect: (id: string) => void; describedBy?: string }) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const layer = useRef<LayerGroup | null>(null);
  const markers = useRef(new Map<string, Marker>());
  const select = useRef(onSelect);
  const selectedRef = useRef(selected);
  const [leaflet, setLeaflet] = useState<typeof import("leaflet")>();
  const [showTiles, setShowTiles] = useState(false);

  useEffect(() => { select.current = onSelect; }, [onSelect]);
  useEffect(() => {
    let active = true;
    import("leaflet").then((L) => {
      if (!active || !container.current) return;
      const instance = L.map(container.current, { scrollWheelZoom: false, zoomAnimation: false, fadeAnimation: false }).setView([42.503, 27.472], 14);
      map.current = instance;
      layer.current = L.layerGroup().addTo(instance);
      let hasTile = false;
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).on("loading", () => { hasTile = false; })
        .on("tileload", () => { hasTile = true; setShowTiles(true); })
        .on("load", () => {
          if (hasTile) return;
          // Leaflet may retain loaded tiles after a pan even when incoming requests fail.
          const loaded = container.current?.querySelectorAll(".leaflet-tile-loaded").length ?? 0;
          if (!loaded) setShowTiles(false);
        }).addTo(instance);
      setLeaflet(L);
    }).catch(() => { if (active) setShowTiles(false); });
    return () => {
      active = false;
      map.current?.remove();
      map.current = null;
      layer.current = null;
    };
  }, []);

  useEffect(() => {
    selectedRef.current = selected;
    for (const [id, marker] of markers.current) markSelected(marker, id === selected);
  }, [selected]);

  useEffect(() => {
    if (!leaflet || !layer.current || !map.current) return;
    const points = reports.filter((report) => report.location);
    layer.current.clearLayers();
    markers.current.clear();
    for (const report of points) {
      const popup = document.createElement("span");
      popup.textContent = report.title;
      // Leaflet markers get tabindex and role="button" (circle markers cannot take focus).
      // Leaflet only maps Enter to popups, so Enter and Space are handled here (on keydown, so Space does not scroll the page).
      const marker = leaflet.marker([report.location!.latitude, report.location!.longitude], {
        keyboard: true,
        icon: leaflet.divIcon({ className: `barrier-marker ${report.severity.level}`, html: severityShapeSvg(report.severity.level), iconSize: [26, 26], iconAnchor: [13, 13] }),
      }).bindTooltip(popup).on("click", () => select.current(report.id)).on("keydown", (event) => {
        const { key } = (event as LeafletKeyboardEvent).originalEvent;
        if (key !== "Enter" && key !== " ") return;
        event.originalEvent.preventDefault();
        select.current(report.id);
      }).addTo(layer.current);
      marker.getElement()?.setAttribute("aria-label", barrierLabel(report));
      markSelected(marker, report.id === selectedRef.current);
      markers.current.set(report.id, marker);
    }
    if (points.length) map.current.fitBounds(leaflet.latLngBounds(points.map(({ location }) => [location!.latitude, location!.longitude])), { padding: [35, 35], maxZoom: 16, animate: false });
  }, [leaflet, reports]);

  return <div className="map-body">
    <div className={`leaflet-map-frame ${showTiles ? "" : "map-hidden"}`} aria-hidden={!showTiles}>
      <div ref={container} className="leaflet-map" role="region" aria-label="Pedestrian barrier map" aria-describedby={describedBy} />
    </div>
    {!showTiles && <Schematic reports={reports} selected={selected} onSelect={onSelect} />}
  </div>;
}
