import { publicDemoEnabled } from "@/lib/public-demo/mode";
import { Suspense } from "react";
import { Reports } from "@/components/dashboard/reports";

export default function ReportsPage() { return <Suspense fallback={<main id="main" tabIndex={-1} className="shell page">Loading reports…</main>}><Reports publicDemo={publicDemoEnabled()} /></Suspense>; }
