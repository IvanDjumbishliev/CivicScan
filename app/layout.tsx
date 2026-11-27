import type { Metadata } from "next";
import { Nav } from "@/components/ui/nav";
import "leaflet/dist/leaflet.css";
import "./globals.css";

export const metadata: Metadata = { title: "CivicScan | Urban infrastructure monitoring", description: "Map infrastructure defects and estimate cumulative human time lost." };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body><Nav />{children}</body></html>;
}
