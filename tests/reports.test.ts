import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";

Object.assign(globalThis, { React });
import type { InfrastructureReport } from "@/lib/contracts";
import { currentPriority, demoAssumptions, estimateImpact } from "@/lib/impact";
import { ReportDetails } from "@/components/ui/report-details";
import { StreetSignal } from "@/components/projects/report-card";
import { ManualReport } from "@/components/scanner/manual-report";

const render = <P extends object>(component: React.FunctionComponent<P>, props: P) => renderToStaticMarkup(createElement(component, props));
const report = (overrides: Partial<InfrastructureReport> = {}): InfrastructureReport => ({
  id: "r1", mode: "demo", title: "Broken paving", description: "Synthetic observation.", category: "damaged-sidewalk",
  severity: { level: "high", confidence: 0.6, explanation: "Synthetic severity." }, assumptions: demoAssumptions,
  location: { latitude: 42.4992, longitude: 27.4715, accuracyM: 8 }, sessionId: null, captureId: null,
  createdAt: "2026-11-28T10:00:00.000Z", updatedAt: "2026-11-28T10:00:00.000Z", status: "pending", source: "synthetic",
  impact: estimateImpact(demoAssumptions, "high"), evidence: null, ...overrides,
});

it("puts title, street, category, score and verification up front and the breakdown in a disclosure", () => {
  const value = report();
  const html = render(ReportDetails, { report: value, street: "Александровска" });
  for (const text of ["Broken paving", "ул. „Александровска“", "Damaged sidewalk", "2026-11-28", `${currentPriority(value)} / 100`, "Verify on site", "Synthetic demo", `Why priority ${currentPriority(value)}?`]) expect(html).toContain(text);
  expect(html.indexOf("<details")).toBeLessThan(html.indexOf("Accessibility impact"));
  expect(html).not.toContain("No image attached");
  expect(render(ReportDetails, { report: report({ location: null }) })).toContain("No map position");
});

it("shares the NOT DONE / RESOLVED block with the map card", () => {
  expect(render(StreetSignal, { report: { status: "pending" }, signal: null, state: { status: "loading" } })).toContain("NOT DONE");
  expect(render(StreetSignal, { report: { status: "resolved" }, signal: null, state: { status: "loading" } })).toContain("RESOLVED");
});

it("embeds the add form compactly with a one-tap location option", () => {
  const html = render(ManualReport, { compact: true, sessionId: null, captureId: null, location: null });
  expect(html).not.toContain("<h2");
  expect(html).toContain('aria-label="Report a barrier"');
  expect(html).toContain("Use my location");
});
