import Link from "next/link";
import { Activity, Clock3, MapPinned, ScanLine, ShieldCheck } from "lucide-react";
import { Schematic } from "@/components/map/schematic";

export default function Home() {
  return <main className="shell landing">
    <section className="hero">
      <div className="hero-copy">
        <p className="eyebrow"><span /> Urban infrastructure intelligence</p>
        <h1>Find street defects.<br /><em>See what they cost.</em></h1>
        <p className="lead">CivicScan connects street-level observations with location, image evidence, and estimated time lost. See where repairs could give people the most time back.</p>
        <div className="actions"><Link className="button primary" href="/scan"><ScanLine size={19} /> Start scan</Link><Link className="button secondary" href="/dashboard"><MapPinned size={19} /> Explore city map</Link></div>
      </div>
      <div className="hero-map panel">
        <div className="panel-heading"><span className="tile-icon"><MapPinned size={19} /></span><div><h2>Burgas, Bulgaria</h2><p>Infrastructure overview</p></div><span className="pill">Demo preview</span></div>
        <div className="map-body"><Schematic reports={[]} illustrative /></div>
        <div className="legend">{["low", "moderate", "high", "critical"].map((level) => <span key={level}><i className={`dot ${level}`} />{level}</span>)}</div>
      </div>
    </section>
    <section className="home-grid" aria-label="How CivicScan works">
      <article className="panel feature"><Activity /><h2>Collect evidence</h2><p>Start a pedestrian scan or file a manual report with a photo and location.</p></article>
      <article className="panel feature"><ShieldCheck /><h2>Review observations</h2><p>Inspect candidate defects, review their evidence, and correct the report.</p></article>
      <article className="panel feature"><Clock3 /><h2>Estimate time lost</h2><p>Combine assumed daily footfall and delay to estimate cumulative person-hours.</p></article>
    </section>
  </main>;
}
