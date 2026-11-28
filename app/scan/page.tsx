import { Suspense } from "react";
import { Scanner } from "@/components/scanner/scanner";
export default function ScanPage() { return <Suspense fallback={<main id="main" tabIndex={-1} className="shell page">Loading scanner…</main>}><Scanner /></Suspense>; }
