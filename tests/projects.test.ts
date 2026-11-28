import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// Same classic-runtime shim as tests/accessibility.test.ts.
Object.assign(globalThis, { React });
import type { InfrastructureReport } from "@/lib/contracts";
import { demoAssumptions, estimateImpact, summarizeReports } from "@/lib/impact";
import { loadProjects, maxExternalProjects, normalizeProjects, sampleProjects, type ProjectLoadResult } from "@/lib/impact/projects";
import { ProjectDetails, ProjectLayerToggle, ProjectPanel, projectLabel } from "@/components/projects/project-panel";
import { Schematic } from "@/components/map/schematic";
import { barrierLabel } from "@/components/ui/severity";

function render<P extends object>(component: React.FunctionComponent<P>, props: P) {
  return renderToStaticMarkup(createElement(component, props));
}
const respond = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })) as unknown as typeof fetch;

// Shape proposed for `project` in data_contract.json.
const contractRecord = {
  id: "p-1", name: "Crossing upgrade", location: "Central district", lat: 42.5, lon: 27.47,
  budget_eur: 120000, budget_kind: "contract", accessibility_scope: "Tactile paving", status: "in_progress",
  source_url: "https://example.org/projects/p-1",
};

describe("project normalization", () => {
  it("maps the data contract project record to the frontend shape", () => {
    const { projects, rejected } = normalizeProjects([{ ...contractRecord, program: "Regional programme", summary: "Kerb work." }], "external", "example.org");
    expect(rejected).toBe(0);
    expect(projects[0]).toEqual({
      id: "p-1", title: "Crossing upgrade", location: { latitude: 42.5, longitude: 27.47 }, locationLabel: "Central district",
      program: "Regional programme", status: "in_progress", summary: "Kerb work.", accessibilityScope: "Tactile paving",
      budgetEur: 120000, budgetKind: "contract", sourceUrl: "https://example.org/projects/p-1", sourceLabel: "example.org", origin: "external",
    });
  });

  it("accepts a { projects } wrapper, `fund` as programme and missing optional fields as null", () => {
    const { projects } = normalizeProjects({ projects: [{ id: 7, title: "Bus stops", fund: "Cohesion" }] }, "external", "x");
    expect(projects[0]).toMatchObject({ id: "7", title: "Bus stops", program: "Cohesion", location: null, status: null, budgetEur: null, sourceUrl: null });
  });

  it("skips invalid and duplicate records and counts them", () => {
    const { projects, rejected } = normalizeProjects([
      contractRecord, contractRecord, { id: "no-name" }, { ...contractRecord, id: "bad-lat", lat: 200 }, { ...contractRecord, id: "bad-status", status: "done" }, "text", null,
    ], "external", "x");
    expect(projects.map(({ id }) => id)).toEqual(["p-1"]);
    expect(rejected).toBe(6);
  });

  it("drops non-web source links so a record cannot inject a script URL", () => {
    const { projects } = normalizeProjects([{ ...contractRecord, source_url: "javascript:alert(1)" }, { ...contractRecord, id: "p-2", source_url: "not a url" }], "external", "x");
    expect(projects.map(({ sourceUrl }) => sourceUrl)).toEqual([null, null]);
  });

  it("caps the number of accepted records", () => {
    const many = Array.from({ length: maxExternalProjects + 3 }, (_, i) => ({ id: `p${i}`, name: `Project ${i}` }));
    const { projects, rejected } = normalizeProjects(many, "external", "x");
    expect(projects).toHaveLength(maxExternalProjects);
    expect(rejected).toBe(3);
  });

  it("returns nothing for data that is not a list", () => {
    expect(normalizeProjects({ items: [] }, "external", "x")).toEqual({ projects: [], rejected: 0 });
  });
});

describe("project loader and fallback", () => {
  it("uses the illustrative sample when no endpoint is configured, without fetching", async () => {
    const fetcher = respond([]);
    const result = await loadProjects({ url: null, fetcher });
    expect(fetcher).not.toHaveBeenCalled();
    expect(result.origin).toBe("sample");
    expect(result.projects).toEqual(sampleProjects);
    expect(result.notice).toMatch(/illustrative sample/i);
  });

  it("loads and labels external records from a configured endpoint", async () => {
    const result = await loadProjects({ url: "https://data.example.org/projects.json", fetcher: respond([contractRecord, { id: "x" }]) });
    expect(result.origin).toBe("external");
    expect(result.projects).toHaveLength(1);
    expect(result.projects[0]).toMatchObject({ origin: "external", sourceLabel: "data.example.org" });
    expect(result.notice).toBe("Showing 1 public project record from data.example.org. Skipped 1 invalid record.");
  });

  it.each([
    ["an HTTP error", respond({}, 503), /unavailable \(HTTP 503\)/],
    ["a network failure", vi.fn(async () => { throw new TypeError("Failed to fetch"); }) as unknown as typeof fetch, /could not be loaded/],
    ["invalid JSON", vi.fn(async () => new Response("<html>", { status: 200 })) as unknown as typeof fetch, /could not be loaded/],
    ["no valid records", respond([{ id: "x" }]), /no valid records/],
  ])("falls back to the sample on %s", async (_, fetcher, notice) => {
    const result = await loadProjects({ url: "https://data.example.org/p.json", fetcher });
    expect(result.origin).toBe("sample");
    expect(result.projects).toEqual(sampleProjects);
    expect(result.notice).toMatch(notice);
  });

  it("refuses a non-web endpoint", async () => {
    const fetcher = respond([contractRecord]);
    const result = await loadProjects({ url: "file:///etc/passwd", fetcher });
    expect(fetcher).not.toHaveBeenCalled();
    expect(result.origin).toBe("sample");
  });

  it("rethrows when the caller aborts", async () => {
    const controller = new AbortController();
    controller.abort();
    const fetcher = vi.fn(async () => { throw new DOMException("Aborted", "AbortError"); }) as unknown as typeof fetch;
    await expect(loadProjects({ url: "https://data.example.org/p.json", fetcher, signal: controller.signal })).rejects.toThrow();
  });
});

describe("sample projects are clearly illustrative", () => {
  it("marks every sample record as sample, with no budget or external link", () => {
    for (const project of sampleProjects) {
      expect(project.origin).toBe("sample");
      expect(project.title).toMatch(/^Sample project:/);
      expect(project.program).toMatch(/illustrative label/);
      expect(project.summary).toMatch(/does not describe a real project/);
      expect(project.budgetEur).toBeNull();
      expect(project.sourceUrl).toBeNull();
    }
  });
});

describe("project layer UI", () => {
  const sample: ProjectLoadResult = { origin: "sample", projects: [...sampleProjects], rejected: 0, notice: "Showing illustrative sample projects." };
  const [external] = normalizeProjects([contractRecord], "external", "example.org").projects;

  it("renders a labelled toggle that controls the project layer", () => {
    const off = render(ProjectLayerToggle, { checked: false, onChange: () => {}, count: 4 });
    expect(off).toContain('type="checkbox"');
    expect(off).toContain('aria-controls="project-layer"');
    expect(off).not.toContain("checked=");
    expect(off).toContain("Show EU / public projects on the map");
    expect(off).not.toContain("(4)");
    const on = render(ProjectLayerToggle, { checked: true, onChange: () => {}, count: 4 });
    expect(on).toContain('checked=""');
    expect(on).toContain("(4)");
  });

  it("labels every listed sample project and explains it is not a barrier metric", () => {
    const html = render(ProjectPanel, { result: sample, loading: false, onSelect: () => {} });
    expect(html).toContain('id="project-layer"');
    expect(html).toContain("not counted in barrier metrics or the priority queue");
    expect(html).toContain('role="status" class="notice-inline">Showing illustrative sample projects.');
    // One tag per list row plus one in the selected-project details.
    expect(html.split(">Illustrative sample</span>").length - 1).toBe(sampleProjects.length + 1);
    expect(html).not.toContain("External public record");
  });

  it("labels external records and links their http(s) source in a new tab", () => {
    const html = render(ProjectDetails, { project: external });
    expect(html).toContain(">External public record</span>");
    expect(html).toContain('href="https://example.org/projects/p-1" target="_blank" rel="noopener noreferrer"');
    expect(html).toContain("(opens in a new tab)");
    expect(html).toContain("€120,000 (contract value)");
  });

  it("states unpublished budgets and status instead of inventing them", () => {
    const html = render(ProjectDetails, { project: { ...external, budgetEur: null, status: null, location: null, locationLabel: null } });
    expect(html).toContain("Budget not published");
    expect(html).toContain("Status not published");
    expect(html).toContain("Not published · not on the map");
  });

  it("shows a loading status before records arrive", () => {
    expect(render(ProjectPanel, { result: null, loading: true, onSelect: () => {} })).toContain('role="status">Loading project records');
  });

  it("gives project markers a spoken label that says they are not barriers", () => {
    expect(projectLabel(sampleProjects[0])).toBe("Sample project: step-free crossings. EU or public project, Planned, Illustrative sample. Not a barrier observation.");
  });

  it("draws project markers on the offline map separately from barrier markers", () => {
    const barrier: InfrastructureReport = {
      id: "b-1", mode: "demo", title: "Broken paving", description: "Synthetic.", category: "damaged-sidewalk",
      severity: { level: "moderate", confidence: 0.6, explanation: "Synthetic." }, assumptions: demoAssumptions,
      location: { latitude: 42.4992, longitude: 27.4715, accuracyM: 8 }, sessionId: null, captureId: null,
      createdAt: "2026-11-28T10:00:00.000Z", updatedAt: "2026-11-28T10:00:00.000Z", status: "pending", source: "synthetic",
      impact: estimateImpact(demoAssumptions, "moderate"), evidence: null,
    };
    const html = render(Schematic, { reports: [barrier], projects: [...sampleProjects], selectedProject: "sample-project-2", onSelectProject: () => {} });
    expect(html.match(/class="map-point project"/g)).toHaveLength(sampleProjects.length);
    expect(html).toContain(`aria-label="${barrierLabel(barrier)}"`);
    expect(html).toMatch(/aria-label="Sample project: pedestrian street resurfacing\.[^"]*"[^>]*aria-pressed="true"/);
    // Barrier metrics only ever see barrier reports.
    expect(summarizeReports([barrier])).toMatchObject({ total: 1, open: 1 });
  });

  it("leaves the offline map without project markers when the layer is off", () => {
    expect(render(Schematic, { reports: [] })).not.toContain("map-point project");
  });
});
