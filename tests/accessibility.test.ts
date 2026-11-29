import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

// Vitest compiles component JSX with the classic runtime (React.createElement), while Next uses the
// automatic runtime. Exposing React globally lets these tests render components without changing the
// shared vitest.config.ts.
Object.assign(globalThis, { React });
import { level, status, type InfrastructureReport } from "@/lib/contracts";
import { currentPriority, demoAssumptions, estimateImpact } from "@/lib/impact";
import Home from "@/app/page";
import RootLayout from "@/app/layout";
import { Schematic } from "@/components/map/schematic";
import { ModeSelect } from "@/components/ui/mode-select";
import { ReportDetails } from "@/components/ui/report-details";
import { AssumptionsFields } from "@/components/ui/assumptions-fields";
import { SyntheticTag, isSynthetic } from "@/components/ui/synthetic-tag";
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

describe("priority explanation", () => {
  it("shows a breakdown whose parts add up to the saved score, with confidence kept separate", () => {
    const value = report();
    const html = render(ReportDetails, { report: value });
    const points = [...html.matchAll(/<b>(\d+) pts<\/b>/g)].map((match) => Number(match[1]));
    expect(points).toHaveLength(2);
    expect(html).not.toMatch(/person-(hours|minutes|days)|Time lost|Disruption/);
    expect(points.reduce((a, b) => a + b, 0)).toBe(value.impact.priority);
    expect(html).toContain(`<b>${value.impact.priority} / 100</b>`);
    expect(html).toContain("Confidence is reported separately and does not change priority");
    expect(html).toContain("team assumption, not a validated model");
    expect(html).not.toContain("earlier formula");
  });

  it("flags a saved score from an earlier formula until the report is saved", () => {
    const value = report();
    const html = render(ReportDetails, { report: { ...value, impact: { ...value.impact, priority: value.impact.priority + 5 } } });
    expect(html).toContain(`This saved score (${value.impact.priority + 5}) was calculated with an earlier formula. The current formula gives ${value.impact.priority}.`);
  });

  it("shows and announces the current priority everywhere when the stored score is stale", () => {
    const value = report();
    const stale = { ...value, impact: { ...value.impact, priority: value.impact.priority - 7 } };
    const current = currentPriority(stale);
    expect(current).toBe(value.impact.priority);
    const html = render(ReportDetails, { report: stale });
    expect(html).toContain(`<span aria-hidden="true">${current} / 100</span><span class="sr-only">${priorityText(current)}</span>`);
    expect(html).toContain(`<b>${current} / 100</b>`);
    expect(barrierLabel(stale)).toContain(priorityText(current));
    expect(barrierLabel(stale)).not.toContain(priorityText(stale.impact.priority));
    expect(render(Schematic, { reports: [stale], onSelect: () => {} })).toContain(`aria-label="${barrierLabel(stale)}"`);
  });

  it("scores a critical barrier with accessibility impact 0.5 at or above high priority without a time factor", () => {
    const assumptions = { ...demoAssumptions, peoplePerDay: 0, accessibility: 0.5 };
    const html = render(ReportDetails, { report: report({ severity: { level: "critical", confidence: 0.6, explanation: "Synthetic." }, assumptions, impact: estimateImpact(assumptions, "critical") }) });
    expect(html).toContain("<b>74 / 100</b>");
  });

  it("links the accessibility input to the labelled illustrative guide", () => {
    const html = render(AssumptionsFields, { values: demoAssumptions });
    const input = html.match(/<input[^>]*name="accessibility"[^>]*>/)?.[0] ?? "";
    const id = input.match(/aria-describedby="([^"]+)"/)?.[1];
    expect(id).toBeTruthy();
    expect(html).toContain(`id="${id}" class="rubric"`);
    expect(html).toContain("an illustrative team assumption, not a validated scale");
  });
});

describe("synthetic demo labelling", () => {
  const count = (html: string, text: string) => html.split(text).length - 1;

  it("labels a manual report in demo mode as synthetic, alongside its creation source", () => {
    const html = render(ReportDetails, { report: report({ mode: "demo", source: "manual" }) });
    expect(html).toContain(">Synthetic demo</span>");
    expect(html).toContain(">Manual report</span>");
  });

  it("does not label a manual report in live mode as synthetic", () => {
    const html = render(ReportDetails, { report: report({ mode: "live", source: "manual" }) });
    expect(html).not.toContain("Synthetic demo");
    expect(html).toContain(">Manual report</span>");
  });

  it("shows the synthetic label once for seeded synthetic reports", () => {
    expect(count(render(ReportDetails, { report: report({ mode: "demo", source: "synthetic" }) }), "Synthetic demo")).toBe(1);
  });

  it("tags every demo report in lists and nothing in live mode", () => {
    for (const source of ["manual", "synthetic", "image-analysis"] as const) {
      expect(isSynthetic({ mode: "demo", source })).toBe(true);
      expect(render(SyntheticTag, { report: { mode: "demo", source } })).toMatch(/^<span class="pill synthetic"><svg[^>]*aria-hidden="true"[^>]*>.*<\/svg>Synthetic demo<\/span>$/);
    }
    for (const source of ["manual", "image-analysis"] as const) expect(render(SyntheticTag, { report: { mode: "live", source } })).toBe("");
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
