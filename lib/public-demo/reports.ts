import { reportInput } from "@/lib/contracts";
import type { Repository } from "@/lib/database";
import { makeReport } from "@/lib/database/observations";
import { demoAssumptions } from "@/lib/impact";

const publicScope = "public-demo";
const publicTimestamp = "2026-11-28T10:00:00.000Z";

const fixtures = [
  { id: "burgas-001", title: "Pothole near the Sea Garden", category: "pothole", level: "high", lat: 42.5035, lng: 27.4831, people: 200, delay: 30, description: "Synthetic observation of a road depression near a pedestrian crossing." },
  { id: "burgas-002", title: "Blocked curb ramp on Bogoridi", category: "accessibility-obstacle", level: "critical", lat: 42.4934, lng: 27.4777, people: 310, delay: 42, description: "Synthetic observation of an obstruction along a step-free route." },
  { id: "burgas-003", title: "Broken paving on Aleksandrovska", category: "damaged-sidewalk", level: "moderate", lat: 42.4992, lng: 27.4715, people: 130, delay: 16, description: "Synthetic observation of uneven stones along a pedestrian street." },
  { id: "burgas-004", title: "Uneven approach near the station", category: "uneven-road", level: "low", lat: 42.4898, lng: 27.4693, people: 90, delay: 12, description: "Synthetic observation of a surface change near the station." },
  { id: "burgas-005", title: "Pothole by the north entrance", category: "pothole", level: "moderate", lat: 42.514, lng: 27.4736, people: 120, delay: 18, description: "Synthetic observation of a road depression near the north entrance." },
  { id: "burgas-006", title: "Damaged sidewalk near the market", category: "damaged-sidewalk", level: "high", lat: 42.5004, lng: 27.4634, people: 180, delay: 26, description: "Synthetic observation of displaced concrete on a sidewalk." },
];

function fixtureReport(fixture: typeof fixtures[number]) {
  return makeReport(reportInput.parse({
    mode: "demo", title: fixture.title, category: fixture.category, description: fixture.description,
    severity: { level: fixture.level, confidence: 0.6, explanation: "Illustrative physical severity for the demo." },
    assumptions: { ...demoAssumptions, peoplePerDay: fixture.people, delaySeconds: fixture.delay, accessibility: fixture.category === "accessibility-obstacle" ? 1 : 0.3 },
    location: { latitude: fixture.lat, longitude: fixture.lng, accuracyM: 8 },
  }), "synthetic");
}

const publicFixtures = fixtures.map((fixture) => ({
  ...fixtureReport(fixture),
  id: `public-${fixture.id}`,
  createdAt: publicTimestamp,
  updatedAt: publicTimestamp,
}));

export function seedDemo(db: Repository, publicDemo: boolean) {
  db.transaction(() => {
    if (publicDemo) {
      const existing = new Set(db.list("report", publicScope).map(({ id }) => id));
      for (const report of publicFixtures) {
        if (!existing.has(report.id)) db.save("report", report.id, publicScope, report);
      }
      return;
    }

    for (const fixture of fixtures) {
      if (!db.get("report", fixture.id)) {
        db.save("report", fixture.id, "demo", { ...fixtureReport(fixture), id: fixture.id });
      }
    }
  });
}

export function publicDemoReports(db: Repository) {
  const seeded = new Set(db.list("report", publicScope).map(({ id }) => id));
  // Return canonical fixtures only. An existing database record cannot supply public text, GPS or evidence.
  return publicFixtures.filter(({ id }) => seeded.has(id));
}

export function publicDemoSeedReady(db: Repository) {
  return publicDemoReports(db).length === publicFixtures.length;
}
