"use client";

import { useEffect, useRef } from "react";
import type { InfrastructureReport } from "@/lib/contracts";
import type { PublicProject } from "@/lib/impact/projects";
import { SeverityIcon, barrierLabel } from "@/components/ui/severity";
import { ProjectIcon, projectLabel } from "@/components/projects/project-panel";

type Level = InfrastructureReport["severity"]["level"];

const center = { latitude: 42.502, longitude: 27.474 };
const scale = { latitude: 0.042, longitude: 0.06 };
export function Schematic({ reports, selected, onSelect, illustrative = false, projects = [], selectedProject, onSelectProject }: {
  reports: InfrastructureReport[]; selected?: string; onSelect?: (id: string) => void; illustrative?: boolean;
  projects?: PublicProject[]; selectedProject?: string; onSelectProject?: (id: string) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const locatedProjects = projects.filter((project) => project.location);
  const located: { location: { latitude: number; longitude: number } | null }[] = [...reports.filter((r) => r.location), ...locatedProjects];
  const origin = located.length && !located.some(({ location }) => Math.abs(location!.latitude - center.latitude) < 0.02 && Math.abs(location!.longitude - center.longitude) < 0.03)
    ? located[0].location! : center;
  const mapSpan = located.reduce((span, { location }) => ({
    latitude: Math.max(span.latitude, Math.abs(location!.latitude - origin.latitude) * 2.3),
    longitude: Math.max(span.longitude, Math.abs(location!.longitude - origin.longitude) * 2.3),
  }), scale);
  const burgas = origin === center;

  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    const width = 900;
    const height = 520;
    ctx.fillStyle = "#162936";
    ctx.fillRect(0, 0, width, height);
    const road = (points: number[][], color: string, lineWidth: number) => {
      ctx.beginPath(); ctx.lineWidth = lineWidth; ctx.strokeStyle = color;
      points.forEach(([x, y], i) => i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y));
      ctx.stroke();
    };
    if (burgas) {
      ctx.beginPath(); ctx.moveTo(715, 0); ctx.bezierCurveTo(656, 104, 666, 201, 610, 308);
      ctx.bezierCurveTo(582, 378, 499, 442, 492, 520); ctx.lineTo(900, 520); ctx.lineTo(900, 0);
      ctx.closePath(); ctx.fillStyle = "#102331"; ctx.fill(); ctx.save();
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(715, 0); ctx.bezierCurveTo(656, 104, 666, 201, 610, 308);
      ctx.bezierCurveTo(582, 378, 499, 442, 492, 520); ctx.lineTo(0, 520); ctx.closePath(); ctx.clip();
    }
    for (let i = -8; i < 31; i++) {
      const k = i * 32;
      road([[k - 70, 0], [k + 10, 185], [k + 5, 280], [k + 122, 520]], "#263c49", i % 5 === 0 ? 3 : 1.4);
      road([[0, k + 85], [205, k + 62], [438, k - 5], [900, k - 151]], "#2a404b", i % 4 === 0 ? 3 : 1.3);
    }
    road([[30, 512], [250, 370], [376, 333], [650, 205]], "#3d5356", 5);
    road([[170, 0], [266, 194], [296, 338], [399, 520]], "#3d5356", 5);
    if (burgas) {
      ctx.restore();
      ctx.fillStyle = "#78909c"; ctx.font = "13px sans-serif"; ctx.fillText("B U R G A S", 316, 287);
      ctx.fillStyle = "#698797"; ctx.font = "italic 14px sans-serif"; ctx.fillText("Black Sea", 692, 315);
    }
  }, [burgas]);

  return <div className="schematic" {...(illustrative
    ? { role: "img", "aria-label": "Illustrative map of Burgas with placeholder markers. These are not real reports." }
    : { role: "group", "aria-label": "Offline schematic map of barriers, approximate placement" })}>
    <canvas ref={canvas} width={900} height={520} aria-hidden="true" />
    <span className="map-caption">{illustrative ? "Burgas · illustrative markers, not real reports" : "Offline schematic · approximate placement"}</span>
    {reports.filter((r) => r.location).map((report) => {
      const { latitude, longitude } = report.location!;
      const left = 50 + (longitude - origin.longitude) * 100 / mapSpan.longitude;
      const top = 50 - (latitude - origin.latitude) * 100 / mapSpan.latitude;
      return <button key={report.id} type="button" className={`map-point ${report.severity.level}`} aria-label={barrierLabel(report)} title={report.title} aria-pressed={selected === report.id}
        onClick={() => onSelect?.(report.id)} style={{ left: `${left}%`, top: `${top}%` }}><SeverityIcon level={report.severity.level} size={22} /></button>;
    })}
    {locatedProjects.map((project) => {
      const { latitude, longitude } = project.location!;
      const left = 50 + (longitude - origin.longitude) * 100 / mapSpan.longitude;
      const top = 50 - (latitude - origin.latitude) * 100 / mapSpan.latitude;
      return <button key={`project-${project.id}`} type="button" className="map-point project" aria-label={projectLabel(project)} title={project.title} aria-pressed={selectedProject === project.id}
        onClick={() => onSelectProject?.(project.id)} style={{ left: `${left}%`, top: `${top}%` }}><ProjectIcon size={18} /></button>;
    })}
    {illustrative && ([[42, 58, "critical"], [52, 35, "high"], [49, 45, "moderate"], [59, 51, "high"], [37, 70, "low"], [37, 39, "moderate"]] as const).map(([left, top, level]: readonly [number, number, Level]) =>
      <span key={String(left) + top} className={`map-point ${level}`} aria-hidden="true" style={{ left: `${left}%`, top: `${top}%` }}><SeverityIcon level={level} size={22} /></span>)}
  </div>;
}
