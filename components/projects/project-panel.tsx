import { AlertTriangle, ExternalLink, Landmark, MapPin } from "lucide-react";
import { projectKindLabel, projectsForReport, rankProjects, reviewFlagLabel, type PublicProject, type ReadyProjects, type ReviewFlag } from "@/lib/impact/projects";
import type { ProjectsState } from "@/components/ui/use-projects";
import { fmt } from "@/components/ui/labels";

/** SVG markup for the project map symbol: a square with an inner panel, distinct from every severity shape. */
export const projectShapeSvg = '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><rect x="1.5" y="1.5" width="13" height="13" rx="2.5" fill="#9fb0ff"/><rect x="5" y="5" width="6" height="6" rx="1" fill="#1b2350"/></svg>';

export function ProjectIcon({ size = 14 }: { size?: number }) {
  return <span className="project-icon" style={{ width: size, height: size }} aria-hidden="true" dangerouslySetInnerHTML={{ __html: projectShapeSvg }} />;
}

type Flags = ReadonlyMap<string, ReviewFlag>;
const noFlags: Flags = new Map();

/** Shortened title for cards, markers and labels. Records often repeat long legal subjects. */
export function shortTitle(title: string, max = 140) {
  const clean = title.replace(/\s+/g, " ").replace(/^[„"“]+|[”"“]+$/g, "").trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

const streetText = (project: Pick<PublicProject, "streets">) => project.streets.map(({ name, number }) => `ул. „${name}“${number ? ` № ${number}` : ""}`).join(", ");
const valueText = (project: Pick<PublicProject, "valueEur">) => project.valueEur === null ? null : `€${fmt(project.valueEur, 0)}`;
export const isSyntheticProject = (project: Pick<PublicProject, "id">) => project.id.startsWith("synthetic-procurement-");
const valueLabel = (project: Pick<PublicProject, "kind">) => project.kind === "contract" ? "contract value" : "estimated value";
function NewTab() {
  return <><ExternalLink size={13} aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span></>;
}

/** Spoken description of a project marker. */
export function projectLabel(project: Pick<PublicProject, "id" | "title" | "kind" | "publishedOn" | "streets" | "valueEur">) {
  const value = valueText(project);
  return `${shortTitle(project.title, 100)}. ${projectKindLabel[project.kind]} ${project.publishedOn}${value ? `, ${value} ${valueLabel(project)}` : ""}, ${streetText(project)}. ${isSyntheticProject(project) ? "Synthetic procurement example." : "Public procurement record from ЦАИС ЕОП, not a barrier observation."}`;
}

export function ProjectLayerToggle({ checked, onChange, count }: { checked: boolean; onChange: (checked: boolean) => void; count?: number }) {
  return <label className="check project-toggle">
    <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} aria-controls="project-layer" />
    <span><ProjectIcon /> Procurement layer{checked && count !== undefined ? ` (${count})` : ""}</span>
  </label>;
}

/**
 * Neutral review prompt. States only the count and that the contract may cover other work; it makes
 * no claim about the contractor or the quality of the work.
 */
export function ReviewFlagNote({ flag, street }: { flag: ReviewFlag; street?: string }) {
  return <p className="review-flag" role="note"><AlertTriangle size={16} aria-hidden="true" />
    <span><strong>{reviewFlagLabel}</strong>
      <small>{flag.openReports} open barrier reports {street ? `on ул. „${street}“` : "on this street or within 150 m"} alongside this contract. A prompt to check the street, not a finding about the contractor; the contract may cover other work.</small></span>
  </p>;
}

/** Secondary metadata, hidden behind a native disclosure toggle. */
function MoreDetails({ project }: { project: PublicProject }) {
  return <details className="project-more">
    <summary>More details</summary>
    <dl>
      <div><dt>Buyer</dt><dd>{project.buyer}</dd></div>
      {project.supplier && <div><dt>Contractor</dt><dd>{project.supplier}</dd></div>}
      {project.contractType && <div><dt>Type</dt><dd>{project.contractType}</dd></div>}
      <div><dt>EU funding</dt><dd>{project.euFunded ? project.program ?? "EU-funded, programme not stated" : project.euFunded === false ? "Not EU-funded" : "Not stated"}</dd></div>
      {project.uniqueNumber && <div><dt>Procurement number</dt><dd>{project.uniqueNumber}</dd></div>}
      <div><dt>Full subject</dt><dd>{project.title}</dd></div>
      <div><dt>Map position</dt><dd>{isSyntheticProject(project) ? "Illustrative marker" : project.location ? `OpenStreetMap, from the ${project.locationPrecision === "address" ? "address" : "street name (approximate)"} in the record` : "Not placed: the address could not be located near the reported barrier"}</dd></div>
    </dl>
    {!isSyntheticProject(project) && <p><a href={project.dataUrl} target="_blank" rel="noopener noreferrer">Official open data for {project.publishedOn} <NewTab /></a></p>}
  </details>;
}

/** One matched record: value first, then title, street and a direct link. */
export function ProjectCard({ project, flag, selected = false, onShow }: { project: PublicProject; flag?: ReviewFlag; selected?: boolean; onShow?: (id: string) => void }) {
  const value = valueText(project);
  return <article className={`project-card${selected ? " selected" : ""}${flag ? " flagged" : ""}`} aria-label={shortTitle(project.title, 80)}>
    <p className="project-value">{value ? <>{value} <small>{valueLabel(project)}</small></> : <small>Value not published</small>}</p>
    <h3>{shortTitle(project.title, 110)}</h3>
    <p className="project-context">{streetText(project)} · {projectKindLabel[project.kind]} {project.publishedOn}{project.euFunded ? <> · <span className="pill project-eu">EU-funded</span></> : null}</p>
    {flag && <ReviewFlagNote flag={flag} />}
    <p className="project-actions">
      {!isSyntheticProject(project) && <a href={project.sourceUrl ?? project.dataUrl} target="_blank" rel="noopener noreferrer">{project.sourceUrl ? "Open in ЦАИС ЕОП" : "Open the official record"} <NewTab /></a>}
      {onShow && project.location && <button type="button" className="link-button" aria-pressed={selected} onClick={() => onShow(project.id)}><MapPin size={14} aria-hidden="true" /> {selected ? "Shown on map" : "Show on map"}</button>}
    </p>
    <MoreDetails project={project} />
  </article>;
}

function Progress({ state }: { state: ProjectsState }) {
  if (state.status === "indexing") {
    const percent = state.total ? Math.round(state.done / state.total * 100) : 0;
    return <p role="status">Reading ЦАИС ЕОП open data: {state.done} of {state.total} days ({percent}%)…</p>;
  }
  if (state.status === "loading") return <p role="status">Matching records to report streets…</p>;
  if (state.status === "error") return <p role="alert" className="error">{state.message}</p>;
  return null;
}

/** One-line source statement: what was searched and where it came from. */
export function SourceNote({ data }: { data: ReadyProjects }) {
  const { source } = data;
  if (source.name === "Synthetic procurement examples") return <p className="small">Synthetic procurement example with an illustrative value and location.</p>;
  const failed = source.failedDays.length ? ` ${source.failedDays.length} day${source.failedDays.length === 1 ? "" : "s"} could not be read.` : "";
  return <p className="small">Source: <a href={source.url} target="_blank" rel="noopener noreferrer">ЦАИС ЕОП open data</a>, {source.from} to {source.to}, {fmt(source.regionRecords, 0)} {source.city} records; streets from OpenStreetMap.{failed}</p>;
}

/** Records for the dashboard layer. Pure and props-driven so it renders in tests. */
export function ProjectPanel({ state, flags = noFlags, selected, onSelect, publicDemo = false }: { state: ProjectsState; flags?: Flags; selected?: string; onSelect: (id: string) => void; publicDemo?: boolean }) {
  const projects = state.status === "ready" ? rankProjects(state.data.projects, flags) : [];
  const flagged = projects.filter((project) => flags.has(project.id)).length;
  return <section id="project-layer" className="panel section project-panel" aria-labelledby="project-layer-title">
    <div className="panel-heading flush"><span className="tile-icon project"><Landmark size={19} /></span><div><h2 id="project-layer-title">Public procurement on reported streets</h2>
      <p>{publicDemo ? "Synthetic procurement examples" : "Real ЦАИС ЕОП records naming a reported street · not counted in barrier metrics"}</p></div></div>
    <Progress state={state} />
    {state.status === "ready" && <>
      {flagged > 0 && <p className="review-summary" role="status"><AlertTriangle size={16} aria-hidden="true" /> {flagged} contract{flagged === 1 ? "" : "s"} on streets with several open barrier reports</p>}
      {projects.length ? <ul className="project-cards">{projects.map((project) => <li key={project.id}>
        <ProjectCard project={project} flag={flags.get(project.id)} selected={selected === project.id} onShow={onSelect} />
      </li>)}</ul> : <p className="empty">{publicDemo ? "No synthetic project matches these reports." : "No ЦАИС ЕОП record in this period names the streets of these reports."}</p>}
      <SourceNote data={state.data} />
    </>}
  </section>;
}

/** Records naming one report's street, for the report details area. */
export function ReportStreetProjects({ state, reportId, flags = noFlags, onEnable }: { state: ProjectsState; reportId: string; flags?: Flags; onEnable?: () => void }) {
  if (state.status === "idle") {
    return onEnable ? <div className="street-projects"><button type="button" className="button secondary" onClick={onEnable}><Landmark size={17} /> Find public procurement on this street</button></div> : null;
  }
  if (state.status !== "ready") return <div className="street-projects"><Progress state={state} /></div>;
  const street = state.data.streets.find((item) => item.reportId === reportId)?.street ?? null;
  const projects = projectsForReport(state.data.projects, reportId, flags);
  const flag = projects.map((project) => flags.get(project.id)).find(Boolean);
  return <div className="street-projects" role="region" aria-label="Public procurement on this street">
    <h3 className="inline"><Landmark size={18} /> Public procurement on {street ? `ул. „${street}“` : "this street"}</h3>
    {flag && street && <ReviewFlagNote flag={flag} street={street} />}
    {!street ? <p className="small">OpenStreetMap did not return a street name for this location.</p>
      : projects.length ? <ul className="street-project-list">{projects.slice(0, 5).map((project) => <li key={project.id}>
        <b>{valueText(project) ?? "Value not published"}</b>
        {isSyntheticProject(project) ? <span>{shortTitle(project.title, 100)}</span> : <a href={project.sourceUrl ?? project.dataUrl} target="_blank" rel="noopener noreferrer">{shortTitle(project.title, 100)} <NewTab /></a>}
        <small>{projectKindLabel[project.kind]} {project.publishedOn}{project.euFunded ? " · EU-funded" : ""}</small>
      </li>)}</ul>
      : <p className="small">No ЦАИС ЕОП record from {state.data.source.from} to {state.data.source.to} names ул. „{street}“.</p>}
    {projects.length > 5 && <p className="small">{projects.length - 5} more in the public procurement panel on the dashboard.</p>}
    <SourceNote data={state.data} />
  </div>;
}
