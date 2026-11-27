"use client";

import { useEffect, useRef, useState } from "react";
import type { CircleMarker, Map as LeafletMap, LayerGroup } from "leaflet";
import type { InfrastructureReport } from "@/lib/contracts";
import { severityColor } from "@/components/ui/labels";
import { Schematic } from "./schematic";

export function ReportMap({ reports, selected, onSelect }: { reports: InfrastructureReport[]; selected?: string; onSelect: (id: string) => void }) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const layer = useRef<LayerGroup | null>(null);
  const markers = useRef(new Map<string, CircleMarker>());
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
    for (const [id, marker] of markers.current) marker.setStyle({ radius: id === selected ? 13 : 9, color: id === selected ? "#fff" : "#0b1621" });
  }, [selected]);

  useEffect(() => {
    if (!leaflet || !layer.current || !map.current) return;
    const points = reports.filter((report) => report.location);
    layer.current.clearLayers();
    markers.current.clear();
    for (const report of points) {
      const popup = document.createElement("span");
      popup.textContent = report.title;
      const active = report.id === selectedRef.current;
      const marker = leaflet.circleMarker([report.location!.latitude, report.location!.longitude], {
        radius: active ? 13 : 9, color: active ? "#fff" : "#0b1621", weight: 3, fillColor: severityColor[report.severity.level], fillOpacity: 1,
      }).bindTooltip(popup).on("click", () => select.current(report.id)).addTo(layer.current);
      markers.current.set(report.id, marker);
    }
    if (points.length) map.current.fitBounds(leaflet.latLngBounds(points.map(({ location }) => [location!.latitude, location!.longitude])), { padding: [35, 35], maxZoom: 16, animate: false });
  }, [leaflet, reports]);

  return <div className="map-body">
    <div className={`leaflet-map-frame ${showTiles ? "" : "map-hidden"}`} aria-hidden={!showTiles}>
      <div ref={container} className="leaflet-map" aria-label="Infrastructure issue map" />
    </div>
    {!showTiles && <Schematic reports={reports} selected={selected} onSelect={onSelect} />}
  </div>;
}
