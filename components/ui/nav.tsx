"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ScanLine, LayoutDashboard, ClipboardList, Radar } from "lucide-react";

export function Nav() {
  const path = usePathname();
  return <header className="topbar">
    <div className="shell nav-inner">
      <Link href="/" className="brand"><span className="brand-icon"><Radar size={22} /></span>Civic<span>Scan</span></Link>
      <nav aria-label="Main navigation">
        {[
          { href: "/dashboard", label: "City dashboard", Icon: LayoutDashboard },
          { href: "/scan", label: "Scan", Icon: ScanLine },
          { href: "/reports", label: "Reports", Icon: ClipboardList },
        ].map(({ href, label, Icon }) => <Link key={href} href={href} aria-current={path === href ? "page" : undefined}><Icon size={17} /><span>{label}</span></Link>)}
      </nav>
    </div>
  </header>;
}
