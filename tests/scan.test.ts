import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";

Object.assign(globalThis, { React });
import { Scanner } from "@/components/scanner/scanner";
import { ManualReport } from "@/components/scanner/manual-report";

it("renders one scan flow without a demo/live switch or diagnostic tiles", () => {
  const html = renderToStaticMarkup(createElement(Scanner));
  for (const text of ["Take photo", "Start scan", 'capture="environment"', "Beep on possible barrier", "Reports", "ESP32-CAM (optional)", "Report a barrier"]) expect(html).toContain(text);
  expect(html).not.toContain('aria-label="Data mode"');
  expect(html).not.toMatch(/>\s*(Demo|Live)\s*<\/button>/);
  expect(html).not.toMatch(/Unavailable|Unresolved/);
});

it("files field reports with a clean no-GPS fallback and optional assumptions", () => {
  const none = renderToStaticMarkup(createElement(ManualReport, { sessionId: null, captureId: null, location: null }));
  expect(none).toContain("No GPS fix: saved without a map position.");
  expect(none).toMatch(/<details class="impact-box"><summary>Impact assumptions \(optional\)<\/summary>/);
  expect(none).not.toContain("Attach latest photo");
  const located = renderToStaticMarkup(createElement(ManualReport, { sessionId: "s1", captureId: "c1", location: { latitude: 42.5, longitude: 27.47, accuracyM: 8 } }));
  expect(located).toContain("Attach GPS location (±8 m)");
  expect(located).toContain("Attach latest photo");
});
