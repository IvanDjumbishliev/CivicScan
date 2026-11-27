import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

// Vitest compiles component JSX with the classic runtime (React.createElement), while Next uses the
// automatic runtime. Exposing React globally lets these tests render components without changing the
// shared vitest.config.ts.
Object.assign(globalThis, { React });
import { level, status, type InfrastructureReport } from "@/lib/contracts";
import { demoAssumptions, estimateImpact } from "@/lib/impact";
import Home from "@/app/page";
import RootLayout from "@/app/layout";
import { Schematic } from "@/components/map/schematic";
import { ModeSelect } from "@/components/ui/mode-select";
import { ReportDetails } from "@/components/ui/report-details";
import { SeverityBadge, SeverityLegend, barrierLabel, priorityText, severityShapeSvg, statusLabel } from "@/components/ui/severity";

function render<P extends object>(component: React.FunctionComponent<P>, props: P) {
  return renderToStaticMarkup(createElement(component, props));
}
const report = (overrides: Partial<InfrastructureReport> = {}): InfrastructureReport => ({
  id: "test-001", mode: "demo", title: "Broken paving", description: "Synthetic test observation.", category: "damaged-sidewalk",
  severity: { level: "moderate", confidence: 0.6, explanation: "Synthetic test severity." }, assumptions: demoAssumptions,
  location: { latitude: 42.4992, longitude: 27.4715, accuracyM: 8 }, sessionId: null, captureId: null,
  createdAt: "2026-11-28T10:00:00.000Z", updatedAt: "2026-11-28T10:00:00.000Z", status: "pending", source: "synthetic",
  impact: estimateImpact(demoAssumptions, "moderate"), evidence: null, ...overrides,
});

describe("severity is not conveyed by color alone", () => {
  it("renders a text label and a hidden decorative shape for every level", () => {
    for (const value of level.options) {
      const html = render(SeverityBadge, { level: value });
      expect(html.toLowerCase()).toContain(`${value} severity`);
      expect(html).toMatch(/<svg[^>]*aria-hidden="true"/);
    }
  });

  it("uses a distinct shape for each level", () => {
    const shapes = level.options.map((value) => severityShapeSvg(value).replace(/fill="[^"]*"/, ""));
    expect(new Set(shapes).size).toBe(level.options.length);
  });

  it("labels the legend and every entry in text", () => {
    const html = render(SeverityLegend, {});
    expect(html).toContain('aria-label="Severity key"');
    for (const text of ["Low", "Moderate", "High", "Critical"]) expect(html).toContain(`</svg>${text}</li>`);
  });
});

describe("status and priority have readable text", () => {
  it("has a label for every report status", () => {
    for (const value of status.options) expect(statusLabel[value]).toMatch(/\w/);
    expect(statusLabel.reviewed).toMatch(/unresolved/i);
  });

  it("gives priority scores their scale", () => {
    expect(priorityText(57)).toBe("Priority 57 out of 100");
  });

  it("describes a barrier with severity, category, priority and status", () => {
    const value = report({ status: "reviewed" });
    expect(barrierLabel(value)).toBe(`Broken paving. Moderate severity, Damaged sidewalk, Priority ${value.impact.priority} out of 100, Reviewed, unresolved.`);
  });

  it("renders severity, status and spoken priority in report details", () => {
    const value = report();
    const html = render(ReportDetails, { report: value });
    expect(html).toContain("Moderate severity");
    expect(html).toContain("Status: Pending review");
    expect(html).toContain(`<span class="sr-only">Priority ${value.impact.priority} out of 100</span>`);
  });
});

describe("Demo/Live control", () => {
  it.each(["demo", "live"] as const)("is a labelled group that exposes the %s state", (mode) => {
    const html = render(ModeSelect, { value: mode, onChange: () => {} });
    expect(html).toContain('role="group" aria-label="Data mode"');
    expect(html).toMatch(new RegExp(`aria-pressed="${mode === "demo"}"[^>]*>.*Demo`));
    expect(html).toMatch(new RegExp(`aria-pressed="${mode === "live"}"[^>]*>.*Live`));
    expect(html).toContain('role="status"');
    expect(html).toContain(mode === "demo" ? "synthetic data" : "field data");
  });
});

describe("map alternatives", () => {
  it("exposes offline schematic markers as labelled, pressable buttons", () => {
    const first = report();
    const second = report({ id: "test-002", title: "Blocked ramp", severity: { level: "critical", confidence: 0.6, explanation: "Synthetic." }, location: { latitude: 42.4934, longitude: 27.4777, accuracyM: 8 } });
    const html = render(Schematic, { reports: [first, second], selected: "test-002", onSelect: () => {} });
    expect(html).toContain('role="group" aria-label="Offline schematic map of barriers, approximate placement"');
    expect(html).toContain(`aria-label="${barrierLabel(first)}"`);
    expect(html).toMatch(/aria-label="Blocked ramp\. Critical severity[^"]*"[^>]*aria-pressed="true"/);
    expect(html).toMatch(/aria-label="Broken paving\.[^"]*"[^>]*aria-pressed="false"/);
  });

  it("presents the illustrative landing map as one image, hiding placeholder markers", () => {
    const html = render(Schematic, { reports: [], illustrative: true });
    expect(html).toContain('role="img" aria-label="Illustrative map of Burgas with placeholder markers. These are not real reports."');
    expect(html).not.toContain("<button");
    expect(html.match(/class="map-point[^"]*" aria-hidden="true"/g)).toHaveLength(6);
  });
});

describe("landmarks and skip link", () => {
  it("puts a skip link first, pointing at the main landmark", () => {
    const html = render(RootLayout, { children: createElement("main", { id: "main" }) });
    expect(html).toMatch(/<body><a class="skip-link" href="#main">Skip to main content<\/a><header/);
    expect(html).toContain('<nav aria-label="Main navigation">');
  });

  it("gives the landing page a focusable main target", () => {
    expect(render(Home, {})).toMatch(/^<main id="main" tabindex="-1"/);
  });
});
