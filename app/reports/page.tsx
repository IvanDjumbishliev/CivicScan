import { Suspense } from "react";
import { Reports } from "@/components/dashboard/reports";

export default function ReportsPage() { return <Suspense fallback={<main className="shell page">Loading reports…</main>}><Reports /></Suspense>; }
