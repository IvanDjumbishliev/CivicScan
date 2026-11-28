import { ExternalLink, Landmark } from "lucide-react";
import { projectKindLabel, projectsForReport, type PublicProject, type ReadyProjects } from "@/lib/impact/projects";
import type { ProjectsState } from "@/components/ui/use-projects";
import { fmt } from "@/components/ui/labels";

/** SVG markup for the project map symbol: a square with an inner panel, distinct from every severity shape. */
export const projectShapeSvg = '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><rect x="1.5" y="1.5" width="13" height="13" rx="2.5" fill="#9fb0ff"/><rect x="5" y="5" width="6" height="6" rx="1" fill="#1b2350"/></svg>';

export function ProjectIcon({ size = 14 }: { size?: number }) {
  return <span className="project-icon" style={{ width: size, height: size }} aria-hidden="true" dangerouslySetInnerHTML={{ __html: projectShapeSvg }} />;
}

export const sourceTag = "ЦАИС ЕОП record";

/** Shortened title for lists, markers and labels. Records often repeat long legal subjects. */
export function shortTitle(title: string, max = 140) {
  const clean = title.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

const streetText = (project: Pick<PublicProject, "streets">) => project.streets.map(({ name, number }) => `ул. „${name}“${number ? ` № ${number}` : ""}`).join(", ");

/** Spoken description of a project marker. */
export function projectLabel(project: Pick<PublicProject, "title" | "kind" | "publishedOn" | "streets">) {
  return `${shortTitle(project.title, 100)}. ${projectKindLabel[project.kind]} ${project.publishedOn}, ${streetText(project)}. Public procurement record from ЦАИС ЕОП, not a barrier observation.`;
}

export function ProjectTags({ project }: { project: Pick<PublicProject, "euFunded" | "location"> }) {
  return <span className="tag-row">
    <span className="pill project-origin">{sourceTag}</span>
    {project.euFunded && <span className="pill project-eu">EU-funded</span>}
    {!project.location && <span className="pill">Not on map</span>}
  </span>;
}

export function ProjectLayerToggle({ checked, onChange, count }: { checked: boolean; onChange: (checked: boolean) => void; count?: number }) {
  return <label className="check project-toggle">
    <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} aria-controls="project-layer" />
    <span><ProjectIcon /> Show public procurement on reported streets{checked && count !== undefined ? ` (${count})` : ""}</span>
  </label>;
}

const value = (project: PublicProject) => project.valueEur === null ? "Not published" : `€${fmt(project.valueEur, 2)}`;

export function ProjectDetails({ project }: { project: PublicProject }) {
  return <div className="project-detail">
    <ProjectTags project={project} />
    <h3>{project.title}</h3>
    <dl className="details-grid">
      <div><dt>Record</dt><dd>{projectKindLabel[project.kind]} · published {project.publishedOn}</dd></div>
      <div><dt>Reported street{project.streets.length > 1 ? "s" : ""} named in the record</dt><dd>{streetText(project)}</dd></div>
      <div><dt>Buyer</dt><dd>{project.buyer}</dd></div>
      {project.supplier && <div><dt>Contractor</dt><dd>{project.supplier}</dd></div>}
      <div><dt>Type</dt><dd>{project.contractType ?? "Not stated"}</dd></div>
      <div><dt>{project.kind === "contract" ? "Contract value" : "Estimated value"}</dt><dd>{value(project)}</dd></div>
      <div><dt>EU funding</dt><dd>{project.euFunded ? project.program ?? "EU-funded, programme not stated" : project.euFunded === false ? "Not EU-funded" : "Not stated"}</dd></div>
      {project.uniqueNumber && <div><dt>Procurement number</dt><dd>{project.uniqueNumber}</dd></div>}
    </dl>
    <p className="small">{project.location
      ? `Map position found by OpenStreetMap from ${project.locationPrecision === "address" ? "the address" : "the street name"} in the record${project.locationPrecision === "street" ? " (approximate)" : ""}.`
      : "OpenStreetMap could not place this address near the reported barrier, so the record is listed but not mapped."}</p>
    <p className="inline small project-links">
      {project.sourceUrl && <a href={project.sourceUrl} target="_blank" rel="noopener noreferrer">Open in ЦАИС ЕОП <ExternalLink size={13} aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span></a>}
      <a href={project.dataUrl} target="_blank" rel="noopener noreferrer">Official open data for {project.publishedOn} <ExternalLink size={13} aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span></a>
    </p>
  </div>;
}

function Progress({ state }: { state: ProjectsState }) {
  if (state.status === "indexing") {
    const percent = state.total ? Math.round(state.done / state.total * 100) : 0;
    return <p role="status">Reading ЦАИС ЕОП open data: {state.done} of {state.total} days ({percent}%). The first scan takes a few minutes; later lookups are instant.</p>;
  }
  if (state.status === "loading") return <p role="status">Looking up the streets of these reports and matching public procurement records…</p>;
  if (state.status === "error") return <p role="alert" className="error">{state.message}</p>;
  return null;
}

/** Source line stating exactly what was searched. */
export function SourceNote({ data }: { data: ReadyProjects }) {
  const { source } = data;
  const failed = source.failedDays.length ? ` ${source.failedDays.length} day${source.failedDays.length === 1 ? "" : "s"} could not be read.` : "";
  return <p className="small">Source: <a href={source.url} target="_blank" rel="noopener noreferrer">{source.name}</a>, {source.from} to {source.to}, {fmt(source.regionRecords, 0)} {source.city} records searched. Streets from OpenStreetMap.{failed}</p>;
}

/** Records for the dashboard layer. Pure and props-driven so it renders in tests. */
export function ProjectPanel({ state, selected, onSelect }: { state: ProjectsState; selected?: string; onSelect: (id: string) => void }) {
  const projects = state.status === "ready" ? state.data.projects : [];
  const current = projects.find((project) => project.id === selected) ?? projects[0];
  const streets = state.status === "ready" ? [...new Set(state.data.streets.flatMap(({ street }) => street ? [street] : []))] : [];
  return <section id="project-layer" className="panel section project-panel" aria-labelledby="project-layer-title">
    <div className="panel-heading flush"><span className="tile-icon project"><Landmark size={19} /></span><div><h2 id="project-layer-title">Public procurement on reported streets</h2>
      <p>Real records from Bulgaria&apos;s public procurement system (ЦАИС ЕОП) that name the street where a barrier was reported. They are not barrier observations and are not counted in barrier metrics or the priority queue.</p></div></div>
    <Progress state={state} />
    {state.status === "ready" && <>
      <SourceNote data={state.data} />
      {streets.length > 0 && <p className="small">Streets checked: {streets.join(", ")}.</p>}
      {projects.length ? <ul className="report-list project-list">{projects.map((project) => <li key={project.id}>
        <button type="button" aria-pressed={current?.id === project.id} aria-controls="selected-project" onClick={() => onSelect(project.id)}>
          <ProjectIcon /><span><strong>{shortTitle(project.title)}</strong><small>{projectKindLabel[project.kind]} {project.publishedOn} · {streetText(project)} · {project.buyer}</small><ProjectTags project={project} /></span>
        </button></li>)}</ul>
        : <p className="empty">No ЦАИС ЕОП record in this period names {streets.length ? "these streets" : "a street for these reports"}.</p>}
      {current && <div id="selected-project" role="region" aria-label="Selected procurement record"><ProjectDetails project={current} /></div>}
    </>}
  </section>;
}

/** Records naming one report's street, for the report details area. */
export function ReportStreetProjects({ state, reportId, onEnable }: { state: ProjectsState; reportId: string; onEnable?: () => void }) {
  if (state.status === "idle") {
    return onEnable ? <div className="street-projects"><button type="button" className="button secondary" onClick={onEnable}><Landmark size={17} /> Find public procurement on this street</button></div> : null;
  }
  if (state.status !== "ready") return <div className="street-projects"><Progress state={state} /></div>;
  const street = state.data.streets.find((item) => item.reportId === reportId)?.street ?? null;
  const projects = projectsForReport(state.data.projects, reportId);
  return <div className="street-projects" role="region" aria-label="Public procurement on this street">
    <h3 className="inline"><Landmark size={18} /> Public procurement on {street ? `ул. „${street}“` : "this street"}</h3>
    {!street ? <p className="small">OpenStreetMap did not return a street name for this location.</p>
      : projects.length ? <ul className="street-project-list">{projects.slice(0, 5).map((project) => <li key={project.id}>
        <a href={project.sourceUrl ?? project.dataUrl} target="_blank" rel="noopener noreferrer">{shortTitle(project.title, 120)}<span className="sr-only"> (opens in a new tab)</span></a>
        <small>{projectKindLabel[project.kind]} {project.publishedOn} · {project.buyer}{project.valueEur !== null ? ` · €${fmt(project.valueEur, 0)}` : ""}{project.euFunded ? " · EU-funded" : ""}</small>
      </li>)}</ul>
      : <p className="small">No ЦАИС ЕОП record from {state.data.source.from} to {state.data.source.to} names ул. „{street}“.</p>}
    {projects.length > 5 && <p className="small">{projects.length - 5} more in the public procurement panel.</p>}
    <SourceNote data={state.data} />
  </div>;
}
