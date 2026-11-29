import { cookies } from "next/headers";
import { operatorConfig, operatorCookie, validOperatorToken } from "@/lib/operator/auth";
import type { Metadata } from "next";
import { Nav } from "@/components/ui/nav";
import "leaflet/dist/leaflet.css";
import "./globals.css";
import { publicDemoEnabled } from "@/lib/public-demo/mode";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "CivicScan | Pedestrian accessibility audit", description: "Map street barriers that affect visually impaired pedestrians and prioritize improvements. The Burgas demo focuses on Alexandrovska Street." };

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const publicDemo = publicDemoEnabled();
  const operator = publicDemo && validOperatorToken((await cookies()).get(operatorCookie)?.value);
  return <html lang="en"><body><a className="skip-link" href="#main">Skip to main content</a><Nav publicDemo={publicDemo && !operator} showOperator={publicDemo && !!operatorConfig()} />{publicDemo && <p className="shell small public-demo-banner">{operator ? "Operator session · Live data is private" : "Read-only public demo · Synthetic reports, impact estimates, and procurement examples"}</p>}{children}</body></html>;
}
