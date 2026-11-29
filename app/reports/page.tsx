import { publicDemoEnabled } from "@/lib/public-demo/mode";
import { cookies } from "next/headers";
import { operatorCookie, validOperatorToken } from "@/lib/operator/auth";
import { Suspense } from "react";
import { Reports } from "@/components/dashboard/reports";

export default async function ReportsPage() {
  const cloud = publicDemoEnabled();
  const operator = cloud && validOperatorToken((await cookies()).get(operatorCookie)?.value);
  return <Suspense fallback={<main id="main" tabIndex={-1} className="shell page">Loading reports…</main>}>
    <Reports publicDemo={cloud && !operator} cloudOperator={operator} />
  </Suspense>;
}
