import { cookies } from "next/headers";
import { operatorConfig, operatorCookie, validOperatorToken } from "@/lib/operator/auth";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { publicDemoEnabled } from "@/lib/public-demo/mode";
import { Scanner } from "@/components/scanner/scanner";
export default async function ScanPage() {
  if (publicDemoEnabled() && !validOperatorToken((await cookies()).get(operatorCookie)?.value)) redirect(operatorConfig() ? "/operator" : "/dashboard");
  return <Suspense fallback={<main id="main" tabIndex={-1} className="shell page">Loading scanner…</main>}><Scanner /></Suspense>; }
