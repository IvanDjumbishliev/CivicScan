"use client";

import { useEffect, useRef, useState } from "react";
import type { Map as LeafletMap, LayerGroup, LeafletKeyboardEvent, Marker } from "leaflet";
import type { InfrastructureReport } from "@/lib/contracts";
import type { PublicProject } from "@/lib/impact/projects";
import { barrierLabel, severityShapeSvg } from "@/components/ui/severity";
import { projectLabel, projectShapeSvg, shortTitle } from "@/components/projects/project-panel";
import { Schematic } from "./schematic";
import type { TactileLayer } from "@/components/ui/use-tactile";

const trailColor = "#facc15";

// Marks the selected marker for both sighted users (white ring) and assistive technology (aria-pressed).
function markSelected(marker: Marker, active: boolean) {
  const element = marker.getElement();
  element?.classList.toggle("selected", active);
  element?.setAttribute("aria-pressed", String(active));
  marker.setZIndexOffset(active ? 1000 : 0);
}

type Props = {
  reports: InfrastructureReport[]; selected?: string; onSelect: (id: string) => void; describedBy?: string;
  /** Optional public procurement layer, drawn with its own marker shape and selection. */
  projects?: PublicProject[]; selectedProject?: string; onSelectProject?: (id: string) => void;
  /** Tactile paving seen by the AI, drawn as a yellow layer under the markers. */
  tactile?: TactileLayer;
};

const noProjects: PublicProject[] = [];
const noTactile: TactileLayer = { paths: [], spots: [] };

export function ReportMap({ reports, selected, onSelect, describedBy, projects = noProjects, selectedProject, onSelectProject, tactile = noTactile }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const layer = useRef<LayerGroup | null>(null);
  const markers = useRef(new Map<string, Marker>());
  const projectMarkers = useRef(new Map<string, Marker>());
  const select = useRef(onSelect);
  const selectProject = useRef(onSelectProject);
  const selectedRef = useRef(selected);
  const selectedProjectRef = useRef(selectedProject);
  const [leaflet, setLeaflet] = useState<typeof import("leaflet")>();
  const [showTiles, setShowTiles] = useState(false);

  useEffect(() => { select.current = onSelect; }, [onSelect]);
  useEffect(() => { selectProject.current = onSelectProject; }, [onSelectProject]);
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
    selectedProjectRef.current = selectedProject;
    for (const [id, marker] of projectMarkers.current) markSelected(marker, id === selectedProject);
  }, [selectedProject]);

  useEffect(() => {
    if (!leaflet || !layer.current || !map.current) return;
    const points = reports.filter((report) => report.location);
    const projectPoints = projects.filter((project) => project.location);
    layer.current.clearLayers();
    markers.current.clear();
    projectMarkers.current.clear();
    // Yellow layer, drawn first so markers stay on top: tactile paving the AI saw on located photos. A line
    // joins consecutive sightings of one walk; a lone sighting is a short mark.
    for (const path of tactile.paths) {
      const note = path.snapped ? "Tactile paving seen by the AI, drawn along the walkable path (test output)" : "Tactile paving seen by the AI, straight between GPS fixes (test output)";
      leaflet.polyline(path.points, { color: trailColor, weight: 7, opacity: 0.9, lineCap: "round", lineJoin: "round", dashArray: path.snapped ? undefined : "2 10" }).bindTooltip(note).addTo(layer.current);
    }
    for (const spot of tactile.spots) {
      leaflet.circle(spot, { radius: 8, color: trailColor, weight: 5, fillColor: trailColor, fillOpacity: 0.6 }).bindTooltip("Tactile paving seen by the AI (test output)").addTo(layer.current);
    }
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
    for (const project of projectPoints) {
      const tooltip = document.createElement("span");
      tooltip.textContent = `${shortTitle(project.title, 80)} · ЦАИС ЕОП record`;
      const choose = () => selectProject.current?.(project.id);
      const marker = leaflet.marker([project.location!.latitude, project.location!.longitude], {
        keyboard: true,
        icon: leaflet.divIcon({ className: `project-marker${project.euFunded ? " eu" : ""}`, html: projectShapeSvg, iconSize: [22, 22], iconAnchor: [11, 11] }),
      }).bindTooltip(tooltip).on("click", choose).on("keydown", (event) => {
        const { key } = (event as LeafletKeyboardEvent).originalEvent;
        if (key !== "Enter" && key !== " ") return;
        event.originalEvent.preventDefault();
        choose();
      }).addTo(layer.current);
      marker.getElement()?.setAttribute("aria-label", projectLabel(project));
      markSelected(marker, project.id === selectedProjectRef.current);
      projectMarkers.current.set(project.id, marker);
    }
    const bounds: [number, number][] = [...points, ...projectPoints].map(({ location }) => [location!.latitude, location!.longitude]);
    if (bounds.length) map.current.fitBounds(leaflet.latLngBounds(bounds), { padding: [35, 35], maxZoom: 16, animate: false });
  }, [leaflet, reports, projects, tactile]);

  return <div className="map-body">
    <div className={`leaflet-map-frame ${showTiles ? "" : "map-hidden"}`} aria-hidden={!showTiles}>
      <div ref={container} className="leaflet-map" role="region" aria-label="Pedestrian barrier map" aria-describedby={describedBy} />
    </div>
    {!showTiles && <Schematic reports={reports} selected={selected} onSelect={onSelect} projects={projects} selectedProject={selectedProject} onSelectProject={onSelectProject} />}
  </div>;
}
