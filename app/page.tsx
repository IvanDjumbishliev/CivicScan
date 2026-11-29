import Link from "next/link";
import { publicDemoEnabled } from "@/lib/public-demo/mode";
import { ClipboardCheck, FlaskConical, Footprints, ListOrdered, MapPinned, ScanLine } from "lucide-react";
import type { InfrastructureReport } from "@/lib/contracts";
import { Schematic } from "@/components/map/schematic";
import { categoryLabel } from "@/components/ui/labels";
import { SeverityLegend } from "@/components/ui/severity";

// Barrier types are general descriptions, not findings. Each maps to an existing report category.
const barriers: { title: string; detail: string; category: InfrastructureReport["category"] }[] = [
  { title: "Broken or uneven paving", detail: "Loose stones, cracks and sudden level changes that can catch a cane tip or a foot.", category: "damaged-sidewalk" },
  { title: "Obstacles in the walking line", detail: "Poles, signs, parked vehicles or street furniture standing where people walk.", category: "accessibility-obstacle" },
  { title: "Head-height hazards", detail: "Branches, awnings or signs that a long cane passes underneath.", category: "accessibility-obstacle" },
  { title: "Missing or damaged tactile paving", detail: "Guidance and warning surfaces that are absent, worn or covered.", category: "accessibility-obstacle" },
  { title: "Blocked or missing curb ramps", detail: "Crossings without a safe, detectable transition between sidewalk and road.", category: "accessibility-obstacle" },
];

export default function Home() {
  const publicDemo = publicDemoEnabled();
  return <main id="main" tabIndex={-1} className="shell landing">
    <section className="hero">
      <div className="hero-copy">
        <p className="eyebrow"><span /> Pedestrian accessibility audit</p>
        <h1>Map the barriers.<br /><em>Prioritize safer streets.</em></h1>
        <p className="lead">CivicScan records street-level observations of barriers that affect visually impaired pedestrians. Each report combines location, photo evidence and stated assumptions, so teams can decide which improvements to make first.</p>
        <div className="actions">{!publicDemo && <Link className="button primary" href="/scan"><ScanLine size={19} /> Start a street scan</Link>}<Link className={publicDemo ? "button primary" : "button secondary"} href="/dashboard"><MapPinned size={19} /> View barrier dashboard</Link></div>
      </div>
      <div className="hero-map panel">
        <div className="panel-heading"><span className="tile-icon"><MapPinned size={19} /></span><div><h2>Alexandrovska Street, Burgas</h2><p>Demo focus area</p></div><span className="pill">Synthetic demo</span></div>
        <div className="map-body"><Schematic reports={[]} illustrative /></div>
        <SeverityLegend />
      </div>
    </section>
    <section className="home-grid" aria-label="How CivicScan works">
      <article className="panel feature"><Footprints /><h2>{publicDemo ? "Explore demo reports" : "Walk the street"}</h2><p>{publicDemo ? "Open a map marker or report to see the kind of barrier CivicScan describes." : "Scan a route on foot with phone GPS and an optional ESP32-CAM sensor, or file a manual report for a barrier you can see."}</p></article>
      <article className="panel feature"><ClipboardCheck /><h2>Review the evidence</h2><p>Check each possible barrier against its photo, location and sensor reading before accepting it.</p></article>
      <article className="panel feature"><ListOrdered /><h2>Prioritize improvements</h2><p>Rank barriers by accessibility impact first, then physical severity, with disruption as a secondary factor. {publicDemo ? "Every illustrative assumption is visible in the reports." : "Every assumption is visible and editable."}</p></article>
    </section>
    <section className="panel barriers" aria-labelledby="barriers-heading">
      <div><h2 id="barriers-heading">Barriers CivicScan looks for</h2><p>Common obstacles for people walking with a long cane, a guide dog or low vision.</p></div>
      <ul className="barrier-list">{barriers.map(({ title, detail, category }) => <li key={title}><strong>{title}</strong><p>{detail}</p><small>Report as: {categoryLabel[category]}</small></li>)}</ul>
    </section>
    <aside className="panel notice"><FlaskConical size={20} aria-hidden="true" /><p><strong>About the demo.</strong> The Burgas demo uses synthetic observations, placeholder markers and illustrative assumptions. It does not show real survey results, measurements or municipal decisions.</p></aside>
  </main>;
}
