import { Suspense } from "react";
import { redirect } from "next/navigation";
import { publicDemoEnabled } from "@/lib/public-demo/mode";
import { Scanner } from "@/components/scanner/scanner";
export default function ScanPage() {
  if (publicDemoEnabled()) redirect("/dashboard");
  return <Suspense fallback={<main id="main" tabIndex={-1} className="shell page">Loading scanner…</main>}><Scanner /></Suspense>; }
