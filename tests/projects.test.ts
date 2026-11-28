import * as React from "react";
import { createElement } from "react";
import { mkdtemp, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// Same classic-runtime shim as tests/accessibility.test.ts.
Object.assign(globalThis, { React });
import type { InfrastructureReport } from "@/lib/contracts";
import { demoAssumptions, estimateImpact, summarizeReports } from "@/lib/impact";
import { defaultReviewFlag, distanceKm, notDoneSignal, parseNear, projectsForReport, projectsQuery, projectsResponse, rankProjects, reviewFlagLabel, reviewFlags, type PublicProject, type ReadyProjects } from "@/lib/impact/projects";
import { extractStreetMentions, mentionsOfStreet, streetKey, townOfMention } from "@/lib/impact/public-projects/streets";
import { buildIndex, inRegion, parseAmount, readDay, recentDays, toRecord, type EopRecord, type IndexState } from "@/lib/impact/public-projects/eop";
import { matchProjects } from "@/lib/impact/public-projects/service";
import type { Geocoder } from "@/lib/impact/public-projects/geocode";
import { ProjectCard, ProjectLayerToggle, ProjectPanel, ReportStreetProjects, ReviewFlagNote, projectLabel } from "@/components/projects/project-panel";
import { Schematic } from "@/components/map/schematic";
import { ReportCard } from "@/components/projects/report-card";
import { barrierLabel } from "@/components/ui/severity";

function render<P extends object>(component: React.FunctionComponent<P>, props: P) {
  return renderToStaticMarkup(createElement(component, props));
}

// Subjects copied from ЦАИС ЕОП open data (2026), shortened.
const dentalCentre = "„Ремонт на сграда с идентификатор 07079.612.10.1 по КККР на гр.Бургас и въвеждане на мерки за енергийна ефективност – „Дентален център I”, ул. „Александровска” № 120, гр. Бургас”";
const waterMain = "„Подмяна водопровод етернит ф100 мм по ул. „Александровска“ от бул. „Сан Стефано“ до ул. „Левски“ – гр. Бургас“";
const otherTown = "СМР в  дигитални клубове в гр. Варна, ул. Христо Самсаров 2А, гр. Tроян, ул. „Васил Левски “№ 129 и РД ЦРЧРРИ в гр. Бургас";
const hospital = "„Услуги по сметосъбиране и сметоизвозване на отпадъци за нуждите на УМБАЛ „Александровска“ ЕАД“";

describe("street mentions in procurement text", () => {
  it("extracts quoted, unquoted and numbered street mentions", () => {
    expect(extractStreetMentions(dentalCentre).map(({ name, number }) => [name, number])).toEqual([["Александровска", "120"]]);
    expect(extractStreetMentions("гр. Бургас, ул.”Александровска” №22 „Текущ ремонт")[0]).toMatchObject({ name: "Александровска", number: "22" });
    expect(extractStreetMentions("на ул. Десета №20, с. Димчево")[0]).toMatchObject({ name: "Десета", number: "20" });
    expect(extractStreetMentions("подлез на бул. „Проф. Якимов”, к-с „Славейков”")[0]).toMatchObject({ name: "Проф. Якимов", number: null });
  });

  it("requires a street prefix, so institutions named after a street do not match", () => {
    expect(extractStreetMentions(hospital)).toEqual([]);
    expect(mentionsOfStreet(hospital, "Александровска")).toEqual([]);
  });

  it("does not read a lowercase phrase after a capitalised prefix as a street", () => {
    expect(extractStreetMentions("Улица до кръстовище с улица „Димитър Димов“ при о.т.135").map(({ name }) => name)).toEqual(["Димитър Димов"]);
  });

  it("compares OpenStreetMap names and record spellings by key", () => {
    expect(streetKey("улица „Александровска“")).toBe("александровска");
    expect(streetKey("Васил Левски")).toBe(streetKey("В. Левски"));
    expect(streetKey("бул. Проф. Яким Якимов")).toBe("якимов");
    expect(streetKey("Княз Борис I")).toBe("борис");
  });

  it("places each mention in the town named around it", () => {
    const [varna, troyan] = extractStreetMentions(otherTown);
    expect(townOfMention(otherTown, varna)).toBe("Варна");
    expect(townOfMention(otherTown, troyan)).toBe("Tроян");
    const levski = extractStreetMentions(waterMain).find(({ name }) => name === "Левски")!;
    expect(townOfMention(waterMain, levski)).toBe("Бургас");
  });

  it("keeps only mentions in the configured city", () => {
    const place = { city: "Бургас", cityBuyer: true };
    expect(mentionsOfStreet(otherTown, "Васил Левски", place)).toEqual([]);
    expect(mentionsOfStreet(waterMain, "Левски", place)).toHaveLength(1);
    expect(mentionsOfStreet("на ул. \"Десета\" №20, с. Димчево", "Десета", place)).toEqual([]);
    // No town near the mention: trust it only when the buyer is in the city.
    const noTown = "Улица до кръстовище с улица „Димитър Димов“";
    expect(mentionsOfStreet(noTown, "Димитър Димов", place)).toHaveLength(1);
    expect(mentionsOfStreet(noTown, "Димитър Димов", { city: "Бургас", cityBuyer: false })).toEqual([]);
  });
});

const rawContract = {
  noticeId: 905001, publicationDate: "2026-10-06T10:00:00", uniqueProcurementNumber: "00083-2026-0101", tenderId: 590001,
  tenderName: dentalCentre, contractSubject: dentalCentre, typeOfContract: "Строителство", contractValue: "980788,25", contractCurrency: "EUR",
  buyerName: "ОБЩИНА БУРГАС", isEuFunded: "Не", europeanProgram: "", lotIdentifier: "LOT-0001", supplierName: "СТРОИТЕЛ ЕООД",
};
const rawTender = {
  noticeId: 930001, tenderId: 598001, subject: "Доставка на хляб за детски градини, град София", estimatedValue: "51000,00", currency: "EUR",
  buyerName: "ДЕТСКА ГРАДИНА № 137", isEuFunded: "Да", europeanProgram: "ЕФРР Програма „Развитие на регионите“ 2021-2027", executionPlaceNuts: "BG412", lotIdentifier: null,
};

describe("ЦАИС ЕОП records", () => {
  it("parses Bulgarian decimal amounts", () => {
    expect(parseAmount("1261577,18")).toBe(1261577.18);
    expect(parseAmount("")).toBeNull();
    expect(parseAmount("n/a")).toBeNull();
  });

  it("maps contract and procurement records", () => {
    expect(toRecord(rawContract, "contract", "2026-10-06")).toMatchObject({
      kind: "contract", day: "2026-10-06", title: dentalCentre, buyer: "ОБЩИНА БУРГАС", valueAmount: 980788.25, currency: "EUR",
      euFunded: false, program: null, tenderId: 590001, supplier: "СТРОИТЕЛ ЕООД", contractType: "Строителство",
    });
    expect(toRecord(rawTender, "tender", "2026-11-26")).toMatchObject({ kind: "tender", euFunded: true, program: "ЕФРР Програма „Развитие на регионите“ 2021-2027", executionNuts: "BG412", supplier: null });
    expect(toRecord({ buyerName: "X" }, "tender", "2026-11-26")).toBeNull();
  });

  it("keeps records whose buyer or text names the city", () => {
    expect(inRegion({ buyer: "ОБЩИНА БУРГАС", title: "x" })).toBe(true);
    expect(inRegion({ buyer: "Окръжен съд", title: "Съдебна палата - Бургас" })).toBe(true);
    expect(inRegion({ buyer: "ДЕТСКА ГРАДИНА № 137", title: "град София" })).toBe(false);
  });

  it("lists the days before today, newest first", () => {
    expect(recentDays(3, new Date("2026-11-28T09:00:00Z"))).toEqual(["2026-11-27", "2026-11-26", "2026-11-25"]);
  });
});

/** Fake storage.eop.bg: one listing per day with a contracts and a procurements file. */
function fakeStorage(days: Record<string, { contracts?: unknown[]; tenders?: unknown[] } | 404>) {
  return vi.fn(async (input: string | URL | Request) => {
    const url = decodeURIComponent(String(input));
    const day = /open-data-(\d{4}-\d{2}-\d{2})\//.exec(url)?.[1] ?? "";
    const entry = days[day];
    if (entry === undefined || entry === 404) return new Response("<Error><Code>NoSuchBucket</Code></Error>", { status: 404 });
    if (url.endsWith("/")) {
      const keys = [`данни за договори, публикувани в ЦАИС ЕОП на ${day}.json`, `данни за поръчки, публикувани в ЦАИС ЕОП на ${day}.json`, `данни за анекси на ${day}.json`];
      return new Response(`<?xml version="1.0"?><ListBucketResult>${keys.map((key) => `<Contents><Key>${key}</Key></Contents>`).join("")}</ListBucketResult>`);
    }
    if (url.includes("анекси")) throw new Error("annexes must not be downloaded");
    return Response.json(url.includes("договори") ? entry.contracts ?? [] : entry.tenders ?? []);
  }) as unknown as typeof fetch;
}

describe("ЦАИС ЕОП reader and index", () => {
  it("reads a day's contracts and procurements and keeps only city records", async () => {
    const fetcher = fakeStorage({ "2026-10-06": { contracts: [rawContract], tenders: [rawTender] } });
    const records = await readDay("2026-10-06", { fetcher });
    expect(records?.map(({ kind, buyer }) => [kind, buyer])).toEqual([["contract", "ОБЩИНА БУРГАС"]]);
  });

  it("returns null for an unpublished day", async () => {
    expect(await readDay("2026-11-27", { fetcher: fakeStorage({ "2026-11-27": 404 }) })).toBeNull();
  });

  it("caches settled days on disk and records failed days", async () => {
    const dir = await mkdtemp(join(tmpdir(), "civicscan-eop-test-"));
    const today = new Date("2026-11-28T09:00:00Z");
    const days = recentDays(6, today);
    const storage: Parameters<typeof fakeStorage>[0] = Object.fromEntries(days.map((day) => [day, { contracts: [{ ...rawContract, noticeId: Number(day.replaceAll("-", "")) }] }]));
    const state = (): IndexState => ({ status: "idle", done: 0, total: 0, failedDays: [], records: [], from: null, to: null, builtAt: null });
    const first = fakeStorage(storage);
    const built = await buildIndex(state(), { days: 6, fetcher: first, today, dir, concurrency: 2 });
    expect(built).toMatchObject({ status: "ready", done: 6, total: 6, from: days[5], to: days[0], failedDays: [] });
    expect(built.records).toHaveLength(6);
    // Only days older than three days are settled and cached.
    expect((await readdir(dir)).sort()).toEqual(days.slice(3).map((day) => `Бургас-${day}.json`).sort());

    const failing = vi.fn(async (input: string | URL | Request) => {
      if (decodeURIComponent(String(input)).includes(days[0])) throw new TypeError("network down");
      return (fakeStorage(storage) as unknown as (i: typeof input) => Promise<Response>)(input);
    }) as unknown as typeof fetch;
    const rebuilt = await buildIndex(state(), { days: 6, fetcher: failing, today, dir });
    expect(rebuilt.failedDays).toEqual([days[0]]);
    expect(rebuilt.records).toHaveLength(5);
    // Cached days were not downloaded again.
    const fetched = (failing as unknown as { mock: { calls: [string][] } }).mock.calls.map(([url]) => decodeURIComponent(String(url)));
    expect(fetched.some((url) => days.slice(3).some((day) => url.includes(day)))).toBe(false);
  });
});

const record = (overrides: Partial<EopRecord>): EopRecord => ({
  kind: "contract", day: "2026-10-06", noticeId: 1, tenderId: 590001, lot: "LOT-0001", uniqueNumber: "00083-2026-0101", title: dentalCentre,
  buyer: "ОБЩИНА БУРГАС", contractType: "Строителство", valueAmount: 980788.25, currency: "EUR", euFunded: false, program: null, executionNuts: null, supplier: null, ...overrides,
});
const index = (records: EopRecord[]): IndexState => ({ status: "ready", done: 365, total: 365, failedDays: [], records, from: "2025-11-28", to: "2026-11-27", builtAt: 1 });

function fakeGeocoder(streets: Record<string, string | null>, places: Record<string, { latitude: number; longitude: number } | null> = {}): Geocoder {
  return {
    streetAt: async ({ latitude, longitude }) => streets[`${latitude},${longitude}`] ?? null,
    locate: async ({ street, number }) => {
      const place = places[`${street}|${number ?? ""}`];
      return place ? { ...place, precision: number ? "address" : "street" } : null;
    },
  };
}

describe("matching procurement records to reported streets", () => {
  const alex = { id: "report-alex", latitude: 42.50069, longitude: 27.4695 };
  const levski = { id: "report-levski", latitude: 42.4992, longitude: 27.4715 };

  it("matches records naming the report's street and geocodes their address", async () => {
    const result = await matchProjects([alex], index([record({}), record({ noticeId: 2, title: hospital }), record({ noticeId: 3, title: otherTown, buyer: "ЦЕНТЪР ЗА РАЗВИТИЕ" })]), {
      geocode: fakeGeocoder({ "42.50069,27.4695": "Александровска" }, { "Александровска|120": { latitude: 42.50246, longitude: 27.46858 } }),
    });
    expect(result.streets).toEqual([{ reportId: "report-alex", street: "Александровска" }]);
    expect(result.projects).toHaveLength(1);
    expect(result.projects[0]).toMatchObject({
      kind: "contract", streets: [{ name: "Александровска", number: "120" }], valueEur: 980788.25, matchedReportIds: ["report-alex"],
      location: { latitude: 42.50246, longitude: 27.46858 }, locationPrecision: "address",
      sourceUrl: "https://app.eop.bg/today/590001", dataUrl: "https://storage.eop.bg/open-data-2026-10-06/",
    });
    expect(result.source).toMatchObject({ city: "Бургас", daysScanned: 365, regionRecords: 3, from: "2025-11-28", to: "2026-11-27" });
  });

  it("links one record to every report whose street it names", async () => {
    const result = await matchProjects([alex, levski], index([record({ title: waterMain, tenderId: null })]), {
      geocode: fakeGeocoder({ "42.50069,27.4695": "Александровска", "42.4992,27.4715": "Васил Левски" }),
    });
    expect(result.projects).toHaveLength(1);
    expect(result.projects[0].matchedReportIds.sort()).toEqual(["report-alex", "report-levski"]);
    expect(result.projects[0].streets.map(({ name }) => name).sort()).toEqual(["Александровска", "Левски"]);
    expect(result.projects[0]).toMatchObject({ sourceUrl: null, location: null });
  });

  it("drops geocoded positions far from the matched reports", async () => {
    const result = await matchProjects([alex], index([record({})]), {
      geocode: fakeGeocoder({ "42.50069,27.4695": "Александровска" }, { "Александровска|120": { latitude: 42.35, longitude: 27.46 } }),
    });
    expect(result.projects[0].location).toBeNull();
  });

  it("reports a missing street and leaves non-euro or zero values unpublished", async () => {
    const result = await matchProjects([alex, { id: "nowhere", latitude: 0, longitude: 0 }], index([record({ valueAmount: 0 }), record({ noticeId: 9, currency: "BGN" })]), {
      geocode: fakeGeocoder({ "42.50069,27.4695": "Александровска" }),
    });
    expect(result.streets).toContainEqual({ reportId: "nowhere", street: null });
    expect(result.projects.map(({ valueEur }) => valueEur)).toEqual([null, null]);
  });

  it("produces a response the browser validator accepts", async () => {
    const result = await matchProjects([alex], index([record({})]), { geocode: fakeGeocoder({ "42.50069,27.4695": "Александровска" }) });
    expect(projectsResponse.parse(result)).toEqual(result);
  });
});

describe("projects API query helpers", () => {
  it("round-trips report points and drops malformed values", () => {
    const query = new URLSearchParams(projectsQuery([{ id: "burgas-003", latitude: 42.4992, longitude: 27.4715 }]));
    expect(parseNear([...query.getAll("near"), "bad", "x:91,0", "<script>:1,2", "ok:1,200"])).toEqual([{ id: "burgas-003", latitude: 42.4992, longitude: 27.4715 }]);
  });

  it("caps the number of points", () => {
    expect(parseNear(Array.from({ length: 40 }, (_, i) => `r${i}:42.5,27.47`))).toHaveLength(25);
  });

  it("rejects script links in a response", () => {
    const bad = { status: "ready", source: { name: "x", url: "javascript:alert(1)", city: "Бургас", from: null, to: null, daysScanned: 0, failedDays: [], regionRecords: 0 }, streets: [], projects: [] };
    expect(projectsResponse.safeParse(bad).success).toBe(false);
  });
});

const project = (overrides: Partial<PublicProject> = {}): PublicProject => ({
  id: "contract-1-LOT-0001", kind: "contract", title: dentalCentre, buyer: "ОБЩИНА БУРГАС", supplier: "СТРОИТЕЛ ЕООД", publishedOn: "2026-10-06",
  uniqueNumber: "00083-2026-0101", contractType: "Строителство", valueEur: 980788.25, euFunded: false, program: null,
  streets: [{ name: "Александровска", number: "120" }], location: { latitude: 42.50246, longitude: 27.46858 }, locationPrecision: "address",
  matchedReportIds: ["report-alex"], sourceUrl: "https://app.eop.bg/today/590001", dataUrl: "https://storage.eop.bg/open-data-2026-10-06/", ...overrides,
});
const ready = (projects: PublicProject[], streets: ReadyProjects["streets"] = [{ reportId: "report-alex", street: "Александровска" }]): ReadyProjects => ({
  status: "ready", source: { name: "ЦАИС ЕОП open data (Public Procurement Agency)", url: "https://storage.eop.bg/", city: "Бургас", from: "2025-11-28", to: "2026-11-27", daysScanned: 365, failedDays: [], regionRecords: 3183 },
  streets, projects,
});

type FlagReport = Parameters<typeof reviewFlags>[1][number];
const barrierAt = (id: string, status = "pending", location: FlagReport["location"] = null): FlagReport => ({ id, status, location });

describe("review flag for contracted streets", () => {
  it("defaults to two open reports within 150 m", () => {
    expect(defaultReviewFlag).toEqual({ minOpenReports: 2, nearbyRadiusM: 150 });
  });

  it("flags a contract when enough open reports share its street", () => {
    const flags = reviewFlags([project({ matchedReportIds: ["a", "b"] })], [barrierAt("a"), barrierAt("b", "reviewed")]);
    expect(flags.get("contract-1-LOT-0001")).toEqual({ openReports: 2, reportIds: ["a", "b"] });
  });

  it("ignores resolved reports and stays off below the threshold", () => {
    expect(reviewFlags([project({ matchedReportIds: ["a", "b"] })], [barrierAt("a"), barrierAt("b", "resolved")]).size).toBe(0);
  });

  it("also counts open reports near the contract's mapped position, once each", () => {
    const near = { latitude: 42.5026, longitude: 27.4686 };
    const far = { latitude: 42.4934, longitude: 27.4777 };
    expect(distanceKm(near, project().location!) * 1000).toBeLessThan(150);
    const flags = reviewFlags([project({ matchedReportIds: ["a"] })], [barrierAt("a", "pending", near), barrierAt("b", "pending", near), barrierAt("c", "pending", far)]);
    expect(flags.get("contract-1-LOT-0001")).toEqual({ openReports: 2, reportIds: ["a", "b"] });
  });

  it("only flags awarded contracts, and honours a custom threshold", () => {
    const reports = [barrierAt("a"), barrierAt("b"), barrierAt("c")];
    expect(reviewFlags([project({ kind: "tender", matchedReportIds: ["a", "b", "c"] })], reports).size).toBe(0);
    expect(reviewFlags([project({ matchedReportIds: ["a", "b"] })], reports, { minOpenReports: 3, nearbyRadiusM: 0 }).size).toBe(0);
    expect(reviewFlags([project({ matchedReportIds: ["a", "b", "c"] })], reports, { minOpenReports: 3, nearbyRadiusM: 0 }).size).toBe(1);
  });

  it("uses neutral wording that makes no claim about the contractor", () => {
    const html = render(ReviewFlagNote, { flag: { openReports: 3, reportIds: ["a", "b", "c"] }, street: "Александровска" });
    expect(reviewFlagLabel).toBe("High barrier count on contracted street — review work");
    expect(html).toContain('role="note"');
    expect(html).toContain("3 open barrier reports on ул. „Александровска“ alongside this contract");
    expect(html).toContain("not a finding about the contractor; the contract may cover other work");
    expect(html).not.toMatch(/fraud|corrupt|negligen|guilty|illegal|poor quality/i);
  });
});

describe("public procurement UI", () => {
  it("ranks flagged contracts first, then by stated value, then newest", () => {
    const list = [project({ id: "small", valueEur: 1000 }), project({ id: "none", valueEur: null }), project({ id: "big", valueEur: 900000 }), project({ id: "flagged", valueEur: 50 }), project({ id: "big-older", valueEur: 900000, publishedOn: "2025-12-01" })];
    const flags = new Map([["flagged", { openReports: 2, reportIds: ["a", "b"] }]]);
    expect(rankProjects(list, flags).map(({ id }) => id)).toEqual(["flagged", "big", "big-older", "small", "none"]);
    expect(projectsForReport([...list, project({ id: "other", matchedReportIds: ["x"] })], "report-alex", flags).map(({ id }) => id)).toEqual(["flagged", "big", "big-older", "small", "none"]);
  });

  it("renders a labelled toggle that controls the layer", () => {
    const off = render(ProjectLayerToggle, { checked: false, onChange: () => {}, count: 3 });
    expect(off).toContain('aria-controls="project-layer"');
    expect(off).toContain("Procurement layer");
    expect(off).not.toContain("(3)");
    expect(render(ProjectLayerToggle, { checked: true, onChange: () => {}, count: 3 })).toContain("(3)");
  });

  it("shows indexing progress while the first scan runs", () => {
    const html = render(ProjectPanel, { state: { status: "indexing", done: 73, total: 365 }, onSelect: () => {} });
    expect(html).toContain('role="status">Reading ЦАИС ЕОП open data: 73 of 365 days (20%)');
  });

  it("leads each card with the value, then title, street and a direct link", () => {
    const html = render(ProjectCard, { project: project(), onShow: () => {} });
    const order = ["€980,788", "contract value", "<h3>Ремонт на сграда", "ул. „Александровска“ № 120 · Contract awarded 2026-10-06", "Open in ЦАИС ЕОП", "More details"].map((text) => html.indexOf(text));
    expect(order.every((index) => index >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(html).toContain('href="https://app.eop.bg/today/590001" target="_blank" rel="noopener noreferrer"');
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain("Show on map");
  });

  it("keeps secondary metadata behind a disclosure toggle", () => {
    const html = render(ProjectCard, { project: project({ euFunded: true, program: "ЕФРР Програма „Развитие на регионите“ 2021-2027" }) });
    const more = html.slice(html.indexOf('<details class="project-more">'));
    for (const text of ["Buyer", "ОБЩИНА БУРГАС", "Contractor", "СТРОИТЕЛ ЕООД", "ЕФРР Програма „Развитие на регионите“ 2021-2027", "00083-2026-0101", 'href="https://storage.eop.bg/open-data-2026-10-06/"']) expect(more).toContain(text);
    expect(html.slice(0, html.indexOf("<details"))).not.toContain("СТРОИТЕЛ ЕООД");
    expect(html).toContain(">EU-funded</span>");
  });

  it("handles unpublished values and unmapped records", () => {
    const html = render(ProjectCard, { project: project({ valueEur: null, location: null, locationPrecision: null }), onShow: () => {} });
    expect(html).toContain("Value not published");
    expect(html).not.toContain("Show on map");
    expect(html).toContain("could not be located near the reported barrier");
  });

  it("shows the flag on flagged cards and summarises them in the panel", () => {
    const flags = new Map([["contract-1-LOT-0001", { openReports: 2, reportIds: ["a", "b"] }]]);
    const html = render(ProjectPanel, { state: { status: "ready", data: ready([project(), project({ id: "tender-2", kind: "tender", valueEur: 5 })]) }, flags, onSelect: () => {} });
    expect(html).toContain("1 contract on streets with several open barrier reports");
    expect(html.match(/class="project-card flagged"/g)).toHaveLength(1);
    expect(html.indexOf("project-card flagged")).toBeLessThan(html.indexOf('class="project-card"'));
    expect(html).toContain(reviewFlagLabel);
  });

  it("states the source and that records are not barrier metrics", () => {
    const html = render(ProjectPanel, { state: { status: "ready", data: ready([project()]) }, onSelect: () => {} });
    expect(html).toContain("not counted in barrier metrics");
    expect(html).toContain("ЦАИС ЕОП open data</a>, 2025-11-28 to 2026-11-27, 3,183 Бургас records");
    expect(html).not.toContain("several open barrier reports");
    expect(html).not.toMatch(/sample|illustrative/i);
  });

  it("says plainly when no record names the streets", () => {
    expect(render(ProjectPanel, { state: { status: "ready", data: ready([]) }, onSelect: () => {} })).toContain("No ЦАИС ЕОП record in this period names the streets of these reports.");
  });

  it("shows a report's own street records with value first, or why there are none", () => {
    expect(render(ReportStreetProjects, { state: { status: "idle" }, reportId: "report-alex", onEnable: () => {} })).toContain("Find public procurement on this street");
    const flags = new Map([["contract-1-LOT-0001", { openReports: 2, reportIds: ["a", "b"] }]]);
    const found = render(ReportStreetProjects, { state: { status: "ready", data: ready([project()]) }, reportId: "report-alex", flags });
    expect(found).toContain("Public procurement on ул. „Александровска“");
    expect(found).toContain("2 open barrier reports on ул. „Александровска“");
    expect(found.indexOf("<b>€980,788</b>")).toBeLessThan(found.indexOf('href="https://app.eop.bg/today/590001"'));
    expect(render(ReportStreetProjects, { state: { status: "ready", data: ready([project()]) }, reportId: "report-alex" })).not.toContain(reviewFlagLabel);
    expect(render(ReportStreetProjects, { state: { status: "ready", data: ready([]) }, reportId: "report-alex" })).toContain("No ЦАИС ЕОП record from 2025-11-28 to 2026-11-27 names ул. „Александровска“.");
    expect(render(ReportStreetProjects, { state: { status: "ready", data: ready([], [{ reportId: "report-alex", street: null }]) }, reportId: "report-alex" })).toContain("did not return a street name");
  });

  it("labels project markers as procurement records, not barriers, on the offline map", () => {
    expect(projectLabel(project())).toMatch(/^Ремонт на сграда.*Contract awarded 2026-10-06, €980,788 contract value, ул\. „Александровска“ № 120\. Public procurement record from ЦАИС ЕОП, not a barrier observation\.$/);
    const barrier: InfrastructureReport = {
      id: "b-1", mode: "demo", title: "Broken paving", description: "Synthetic.", category: "damaged-sidewalk",
      severity: { level: "moderate", confidence: 0.6, explanation: "Synthetic." }, assumptions: demoAssumptions,
      location: { latitude: 42.4992, longitude: 27.4715, accuracyM: 8 }, sessionId: null, captureId: null,
      createdAt: "2026-11-28T10:00:00.000Z", updatedAt: "2026-11-28T10:00:00.000Z", status: "pending", source: "synthetic",
      impact: estimateImpact(demoAssumptions, "moderate"), evidence: null,
    };
    const html = render(Schematic, { reports: [barrier], projects: [project(), project({ id: "unmapped", location: null })], selectedProject: "contract-1-LOT-0001", onSelectProject: () => {} });
    expect(html.match(/class="map-point project"/g)).toHaveLength(1);
    expect(html).toContain(`aria-label="${barrierLabel(barrier)}"`);
    expect(html).toMatch(/class="map-point project" aria-label="[^"]*not a barrier observation\."[^>]*aria-pressed="true"/);
    expect(summarizeReports([barrier])).toMatchObject({ total: 1, open: 1 });
    expect(render(Schematic, { reports: [] })).not.toContain("map-point project");
  });
});

describe("NOT DONE signal and report card", () => {
  const near = { latitude: 42.4992, longitude: 27.4715 };
  const far = { latitude: 42.52, longitude: 27.50 };
  const streets = [{ reportId: "report-alex", street: "Александровска" }, { reportId: "other-alex", street: "ул. „Александровска“" }, { reportId: "elsewhere", street: "Васил Левски" }];

  it("is red only with a matched record and more than one open report on the street or nearby", () => {
    const alex = barrierAt("report-alex", "pending", near);
    const data = ready([project()], streets);
    expect(notDoneSignal(alex, [alex], data)).toMatchObject({ street: "Александровска", nearbyOpen: 1, red: false });
    expect(notDoneSignal(alex, [alex, barrierAt("other-alex", "pending", far)], data)).toMatchObject({ nearbyOpen: 2, red: true });
    expect(notDoneSignal(alex, [alex, barrierAt("elsewhere", "pending", { latitude: 42.4996, longitude: 27.4715 })], data)).toMatchObject({ nearbyOpen: 2, red: true });
    expect(notDoneSignal(alex, [alex, barrierAt("other-alex", "resolved", far)], data).red).toBe(false);
    expect(notDoneSignal(alex, [alex, barrierAt("other-alex", "pending", far)], ready([], streets))).toMatchObject({ nearbyOpen: 2, red: false, projects: [] });
    expect(notDoneSignal(barrierAt("report-alex", "resolved", near), [barrierAt("other-alex", "pending", far)], data).red).toBe(false);
  });

  const report = (overrides: Partial<InfrastructureReport> = {}): InfrastructureReport => ({
    id: "report-alex", mode: "demo", title: "Broken paving", description: "Synthetic.", category: "damaged-sidewalk",
    severity: { level: "moderate", confidence: 0.6, explanation: "Synthetic." }, assumptions: demoAssumptions,
    location: { ...near, accuracyM: 8 }, sessionId: null, captureId: null,
    createdAt: "2026-11-28T10:00:00.000Z", updatedAt: "2026-11-28T10:00:00.000Z", status: "pending", source: "synthetic",
    impact: estimateImpact(demoAssumptions, "moderate"), evidence: null, ...overrides,
  });
  const card = (props: Partial<React.ComponentProps<typeof ReportCard>>) => render(ReportCard, { report: report(), reports: [report()], state: { status: "ready", data: ready([project()], streets) }, mode: "demo", onClose: () => {}, ...props });

  it("shows report facts, the matched project name and budget, and a red NOT DONE with a neutral note", () => {
    const html = card({ reports: [report(), report({ id: "other-alex", location: { ...far, accuracyM: 8 } })] });
    for (const text of ["Broken paving", "ул. „Александровска“", "Synthetic demo", "Verify on site", "€980,788", "Ремонт на сграда", 'class="status-flag red"', "NOT DONE", "not a legal or completion verdict", 'aria-label="Close details"']) expect(html).toContain(text);
    expect(html).not.toMatch(/fraud|corrupt|negligen|guilty|illegal/i);
  });

  it("falls back cleanly without a match, while loading, and for resolved reports", () => {
    const none = card({ state: { status: "ready", data: ready([], streets) } });
    expect(none).toContain("No ЦАИС ЕОП record names this street.");
    expect(none).toContain('class="status-flag"');
    expect(card({ state: { status: "indexing", done: 73, total: 365 } })).toContain("Reading ЦАИС ЕОП open data… 20%");
    const done = card({ report: report({ status: "resolved" }) });
    expect(done).toContain("RESOLVED");
    expect(done).not.toContain("NOT DONE");
  });
});
