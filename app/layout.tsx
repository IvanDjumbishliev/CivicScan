import type { Metadata } from "next";
import { Nav } from "@/components/ui/nav";
import "leaflet/dist/leaflet.css";
import "./globals.css";

export const metadata: Metadata = { title: "CivicScan | Pedestrian accessibility audit", description: "Map street barriers that affect visually impaired pedestrians and prioritize improvements. The Burgas demo focuses on Alexandrovska Street." };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body><a className="skip-link" href="#main">Skip to main content</a><Nav />{children}</body></html>;
}
