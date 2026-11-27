import { Suspense } from "react";
import { Scanner } from "@/components/scanner/scanner";
export default function ScanPage() { return <Suspense fallback={<main className="shell page">Loading scanner…</main>}><Scanner /></Suspense>; }
