import { Database, Footprints } from "lucide-react";
import type { ProjectsState } from "@/components/ui/use-projects";
import type { StreetContextState } from "@/components/ui/use-street-context";
import { fmt } from "@/components/ui/labels";

const originLabel = { live: "fetched live", cache: "cached copy", snapshot: "bundled snapshot" } as const;
const n = (value: number) => fmt(value, 0);
const plural = (count: number, one: string, many = `${one}s`) => `${n(count)} ${count === 1 ? one : many}`;
const day = (iso: string) => iso.slice(0, 10);

/** Distances and counts near one report. Context only; it does not affect priority. */
export function ReportStreetContext({ state, reportId }: { state: StreetContextState; reportId: string }) {
  if (state.status !== "ready") return null;
  const context = state.data.reports.find((item) => item.reportId === reportId);
  if (!context) return null;
  const { radiusM } = state.data.source;
  const parts = [
    plural(context.crossings, "crossing") + (context.signalCrossings ? ` (${n(context.signalCrossings)} signalised)` : ""),
    plural(context.stops, "transit stop"),
  ];
  if (context.tactileCrossings) parts.push(`${n(context.tactileCrossings)} with tactile paving`);
  if (context.stepFreeKerbs) parts.push(plural(context.stepFreeKerbs, "step-free kerb"));
  const nearest = [context.nearestCrossingM !== null && `nearest crossing ${n(context.nearestCrossingM)} m`, context.nearestStopM !== null && `nearest stop ${n(context.nearestStopM)} m`].filter(Boolean).join(", ");
  return <p className="small street-context"><Footprints size={16} aria-hidden="true" /> <span><strong>Within {radiusM} m (OpenStreetMap):</strong> {parts.join(" · ")}.{nearest && ` ${nearest[0].toUpperCase()}${nearest.slice(1)}.`} Context only, not part of the priority score.</span></p>;
}

/**
 * Which public data the dashboard uses, how much, and where it appears. Kept apart from barrier
 * metrics and the priority queue.
 */
export function DataSourcesPanel({ projects, context, located, total }: { projects: ProjectsState; context: StreetContextState; located: number; total: number }) {
  const eop = projects.status === "ready" ? projects.data : null;
  const streetsResolved = eop ? eop.streets.filter((item) => item.street).length : null;
  const osm = context.status === "ready" ? context.data.source : null;
  return <section className="panel section data-sources" aria-labelledby="data-sources-title">
    <div className="panel-heading flush"><span className="tile-icon"><Database size={19} /></span><div><h2 id="data-sources-title">Public data sources</h2>
      <p>External open data used for context. None of it changes barrier metrics or the priority score.</p></div></div>
    <dl className="source-list">
      <div><dt><a href="https://storage.eop.bg/" target="_blank" rel="noopener noreferrer">ЦАИС ЕОП open data</a> <small>Public Procurement Agency</small></dt>
        <dd>{eop ? <>{n(eop.source.regionRecords)} {eop.source.city} procurement records from {n(eop.source.daysScanned)} daily files ({eop.source.from} to {eop.source.to}){eop.source.failedDays.length ? `, ${plural(eop.source.failedDays.length, "day")} unreadable` : ""}. {plural(eop.projects.length, "record")} name a reported street; {n(eop.projects.filter((p) => p.location).length)} placed on the map.</>
          : projects.status === "indexing" ? `Indexing daily files: ${n(projects.done)} of ${n(projects.total)}.`
          : projects.status === "error" ? projects.message
          : "Not loaded. Turn on the public projects layer to search it."}
          <small>Shown in: public projects map layer, procurement panel, selected barrier. Cached on disk per day.</small></dd></div>
      <div><dt><a href="https://nominatim.openstreetmap.org/" target="_blank" rel="noopener noreferrer">OpenStreetMap Nominatim</a> <small>geocoding</small></dt>
        <dd>{streetsResolved !== null ? `${n(streetsResolved)} of ${n(eop!.streets.length)} report locations matched to a street name.` : "Used with the procurement search: report location to street, record address to map position."}
          <small>Shown in: street names on procurement matches. At most one request a second, cached on disk.</small></dd></div>
      <div><dt><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap features</a> <small>via Overpass API</small></dt>
        <dd>{osm ? <>{plural(osm.nearReports.crossings, "crossing")}, {plural(osm.nearReports.stops, "transit stop")}, {n(osm.nearReports.tactile)} tactile-paving and {plural(osm.nearReports.stepFree, "step-free kerb")} within {osm.radiusM} m of the {plural(located, "located report")}. Data area: {n(osm.area.crossings)} crossings, {n(osm.area.stops)} stops, {n(osm.area.kerbs)} kerb tags; {originLabel[osm.origin]} from {day(osm.osmTimestamp)}{osm.refreshing ? ", refreshing in the background" : ""}.</>
          : context.status === "pending" || context.status === "error" ? context.message
          : located ? "Loading…" : "No located reports yet."}
          <small>Shown in: selected barrier. OSM tagging is incomplete: an unmapped crossing or tag is not proof it is missing.</small></dd></div>
      <div><dt><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap tiles</a> <small>basemap</small></dt>
        <dd>Map background only. When tiles cannot load, the map falls back to a schematic.<small>Shown in: barrier map. {n(total)} reports in this mode, {n(located)} with a location.</small></dd></div>
    </dl>
  </section>;
}
