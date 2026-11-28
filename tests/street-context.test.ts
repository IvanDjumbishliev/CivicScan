import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

Object.assign(globalThis, { React });
import { contextForReport, covers, osmSnapshot, parseOverpass, summarizeContext, type OsmFeature } from "@/lib/impact/street-context";
import { streetContextService } from "@/lib/impact/osm-context/service";
import { DataSourcesPanel, ReportStreetContext } from "@/components/projects/data-sources";
import bundled from "@/lib/impact/osm-context/burgas-snapshot.json";

const snapshot = osmSnapshot.parse(bundled);
const snapshotTime = Date.parse(snapshot.osmTimestamp);
/** Seeded demo reports (scripts/seed-demo.ts) plus the simulator's start point. */
const demoPoints = [
  { id: "burgas-001", latitude: 42.5035, longitude: 27.4831 }, { id: "burgas-002", latitude: 42.4934, longitude: 27.4777 },
  { id: "burgas-003", latitude: 42.4992, longitude: 27.4715 }, { id: "burgas-004", latitude: 42.4898, longitude: 27.4693 },
  { id: "burgas-005", latitude: 42.514, longitude: 27.4736 }, { id: "burgas-006", latitude: 42.5004, longitude: 27.4634 },
  { id: "sim", latitude: 42.5036, longitude: 27.4758 },
];
const sofia = [{ id: "far", latitude: 42.6977, longitude: 23.3219 }];
const feature = (overrides: Partial<OsmFeature>): OsmFeature => ({ id: 1, kind: "crossing", lat: 42.5, lon: 27.47, signals: false, tactile: null, kerb: null, wheelchair: null, name: null, ...overrides });
const offline = (async () => { throw new Error("offline"); }) as unknown as typeof fetch;
const hung = (() => new Promise(() => {})) as unknown as typeof fetch;
const tempDir = () => mkdtemp(join(tmpdir(), "civicscan-osm-"));
const overpassBody = (elements: unknown[], extra = {}) => new Response(JSON.stringify({ osm3s: { timestamp_osm_base: "2026-11-29T08:00:00Z" }, elements, ...extra }), { status: 200 });

describe("street context", () => {
  it("counts crossings, stops and step-free kerbs within the radius and reports nearest distances", () => {
    const point = { id: "r1", latitude: 42.5, longitude: 27.47 };
    const context = contextForReport(point, [
      feature({ id: 1, signals: true, tactile: true, kerb: "lowered" }),
      feature({ id: 2, lat: 42.5005 }),
      feature({ id: 3, kind: "stop", lat: 42.5003, signals: null, wheelchair: "yes" }),
      feature({ id: 4, lat: 42.51 }),
    ]);
    expect(context).toMatchObject({ crossings: 2, signalCrossings: 1, tactileCrossings: 1, stepFreeKerbs: 1, stops: 1, wheelchairStops: 1, nearestCrossingM: 0, nearestStopM: 33 });
  });

  it("bundles an OSM snapshot that covers every demo report", () => {
    expect(snapshot.features.length).toBeGreaterThan(300);
    expect(covers(snapshot.bbox, demoPoints)).toBe(true);
    expect(covers(snapshot.bbox, sofia)).toBe(false);
    const summary = summarizeContext(demoPoints, snapshot, "snapshot", false);
    expect(summary.source.nearReports.crossings).toBeGreaterThan(0);
    expect(summary.reports).toHaveLength(demoPoints.length);
  });

  it("answers from the snapshot when offline and never waits on a hung network", async () => {
    const dir = await tempDir();
    const ready = await streetContextService({ fetcher: offline, dir, now: () => snapshotTime }).lookup(demoPoints);
    expect(ready).toMatchObject({ status: "ready", source: { origin: "snapshot", refreshing: false } });
    const stale = streetContextService({ fetcher: hung, dir, now: () => snapshotTime + 30 * 86400000 });
    expect(await stale.lookup(demoPoints)).toMatchObject({ status: "ready", source: { origin: "snapshot", refreshing: true } });
    const pending = await streetContextService({ fetcher: hung, dir }).lookup(sofia);
    expect(pending.status).toBe("pending");
  });

  it("fetches uncovered areas in the background, caches them on disk and backs off on failure", async () => {
    const dir = await tempDir();
    let calls = 0;
    const fetcher = (async () => { calls++; return overpassBody([{ type: "node", id: 9, lat: 42.6977, lon: 23.3219, tags: { highway: "crossing", crossing: "traffic_signals" } }]); }) as unknown as typeof fetch;
    const service = streetContextService({ fetcher, dir, endpoints: ["https://overpass.test/api"] });
    expect((await service.lookup(sofia)).status).toBe("pending");
    await service.settled();
    expect(await service.lookup(sofia)).toMatchObject({ status: "ready", source: { origin: "live" }, reports: [{ crossings: 1, signalCrossings: 1 }] });
    expect(JSON.parse(await readFile(join(dir, "overpass-context.json"), "utf8")).features).toHaveLength(1);
    expect(await streetContextService({ fetcher: offline, dir }).lookup(sofia)).toMatchObject({ status: "ready", source: { origin: "cache" } });
    expect(calls).toBe(1);

    let failures = 0;
    const partial = (async () => { failures++; return overpassBody([], { remark: "runtime error: Query timed out" }); }) as unknown as typeof fetch;
    const failing = streetContextService({ fetcher: partial, dir: await tempDir(), endpoints: ["https://a.test", "https://b.test"] });
    await failing.lookup(sofia);
    await failing.settled();
    expect(await failing.lookup(sofia)).toMatchObject({ status: "pending", message: expect.stringMatching(/unavailable/) });
    expect(failures).toBe(2);
  });

  it("parses Overpass elements and drops untagged or malformed ones", () => {
    expect(parseOverpass({ elements: [
      { id: 1, lat: 42.5, lon: 27.4, tags: { highway: "bus_stop", name: "Спирка", wheelchair: "yes" } },
      { id: 2, lat: 42.5, lon: 27.4, tags: { kerb: "flush" } },
      { id: 3, lat: 42.5, lon: 27.4, tags: { amenity: "bench" } },
      { id: 4, tags: { highway: "crossing" } },
    ] }).map(({ id, kind }) => [id, kind])).toEqual([[1, "stop"], [2, "kerb"]]);
    expect(() => parseOverpass({})).toThrow();
  });

  it("renders the sources panel and per-report context without touching priority", () => {
    const data = summarizeContext(demoPoints.slice(0, 1), snapshot, "snapshot", false);
    const panel = renderToStaticMarkup(createElement(DataSourcesPanel, { projects: { status: "idle" }, context: { status: "ready", data }, located: 1, total: 2 }));
    expect(panel).toContain("Public data sources");
    expect(panel).toContain("ЦАИС ЕОП open data");
    expect(panel).toContain("Turn on the public projects layer");
    expect(panel).toContain("bundled snapshot from 2026-11-28");
    expect(panel).toContain("not proof it is missing");
    const line = renderToStaticMarkup(createElement(ReportStreetContext, { state: { status: "ready", data }, reportId: "burgas-001" }));
    expect(line).toContain("Within 100 m (OpenStreetMap)");
    expect(line).toContain("not part of the priority score");
    expect(renderToStaticMarkup(createElement(ReportStreetContext, { state: { status: "loading" }, reportId: "burgas-001" }))).toBe("");
  });
});
