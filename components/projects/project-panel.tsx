import { ExternalLink, Landmark } from "lucide-react";
import { projectOriginLabel, projectStatusLabel, type ProjectLoadResult, type PublicProject } from "@/lib/impact/projects";
import { fmt } from "@/components/ui/labels";

/** SVG markup for the project map symbol: a square with an inner panel, distinct from every severity shape. */
export const projectShapeSvg = '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><rect x="1.5" y="1.5" width="13" height="13" rx="2.5" fill="#9fb0ff"/><rect x="5" y="5" width="6" height="6" rx="1" fill="#1b2350"/></svg>';

export function ProjectIcon({ size = 14 }: { size?: number }) {
  return <span className="project-icon" style={{ width: size, height: size }} aria-hidden="true" dangerouslySetInnerHTML={{ __html: projectShapeSvg }} />;
}

/** Visible provenance tag. Every project carries one, so it is never read as a barrier observation. */
export function ProjectOriginTag({ project }: { project: Pick<PublicProject, "origin"> }) {
  return <span className={`pill project-origin ${project.origin}`}>{projectOriginLabel[project.origin]}</span>;
}

const statusText = (project: Pick<PublicProject, "status">) => project.status ? projectStatusLabel[project.status] : "Status not published";

/** Spoken description of a project marker. */
export function projectLabel(project: Pick<PublicProject, "title" | "status" | "origin">) {
  return `${project.title}. EU or public project, ${statusText(project)}, ${projectOriginLabel[project.origin]}. Not a barrier observation.`;
}

export function ProjectLayerToggle({ checked, onChange, count }: { checked: boolean; onChange: (checked: boolean) => void; count?: number }) {
  return <label className="check project-toggle">
    <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} aria-controls="project-layer" />
    <span><ProjectIcon /> Show EU / public projects on the map{checked && count !== undefined ? ` (${count})` : ""}</span>
  </label>;
}

function budget(project: PublicProject) {
  if (project.budgetEur === null) return "Budget not published";
  const kind = project.budgetKind === "ceiling" ? " (ceiling)" : project.budgetKind === "contract" ? " (contract value)" : "";
  return `€${fmt(project.budgetEur, 0)}${kind}`;
}

export function ProjectDetails({ project }: { project: PublicProject }) {
  return <div className="project-detail">
    <div className="tag-row"><ProjectOriginTag project={project} /><span className="pill">{statusText(project)}</span></div>
    <h3>{project.title}</h3>
    {project.summary && <p>{project.summary}</p>}
    <dl className="details-grid">
      <div><dt>Programme or fund</dt><dd>{project.program ?? "Not stated"}</dd></div>
      <div><dt>Location</dt><dd>{project.locationLabel ?? (project.location ? `${project.location.latitude.toFixed(4)}, ${project.location.longitude.toFixed(4)}` : "Not published")}{!project.location && " · not on the map"}</dd></div>
      <div><dt>Accessibility scope</dt><dd>{project.accessibilityScope ?? "Not stated"}</dd></div>
      <div><dt>Budget</dt><dd>{budget(project)}</dd></div>
    </dl>
    <p className="small">Source: {project.sourceUrl
      ? <a href={project.sourceUrl} target="_blank" rel="noopener noreferrer">{project.sourceLabel} <ExternalLink size={13} aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span></a>
      : project.sourceLabel}</p>
  </div>;
}

/** List and details for the project layer. Pure and props-driven so it renders in tests. */
export function ProjectPanel({ result, loading, selected, onSelect }: { result: ProjectLoadResult | null; loading: boolean; selected?: string; onSelect: (id: string) => void }) {
  const projects = result?.projects ?? [];
  const current = projects.find((project) => project.id === selected) ?? projects[0];
  return <section id="project-layer" className="panel section project-panel" aria-labelledby="project-layer-title">
    <div className="panel-heading flush"><span className="tile-icon project"><Landmark size={19} /></span><div><h2 id="project-layer-title">EU / public projects</h2>
      <p>Context from public project records. Projects are not barrier observations and are not counted in barrier metrics or the priority queue.</p></div></div>
    {loading ? <p role="status">Loading project records…</p> : result && <>
      <p role="status" className={result.origin === "sample" ? "notice-inline" : "small"}>{result.notice}</p>
      {projects.length ? <ul className="report-list project-list">{projects.map((project) => <li key={project.id}>
        <button type="button" aria-pressed={current?.id === project.id} aria-controls="selected-project" onClick={() => onSelect(project.id)}>
          <ProjectIcon /><span><strong>{project.title}</strong><small>{statusText(project)} · {project.program ?? "Programme not stated"}{project.location ? "" : " · not on the map"}</small><ProjectOriginTag project={project} /></span>
        </button></li>)}</ul> : <p className="empty">No project records to show.</p>}
      {current && <div id="selected-project" role="region" aria-label="Selected project details"><ProjectDetails project={current} /></div>}
    </>}
  </section>;
}
