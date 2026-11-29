"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LockKeyhole, ScanLine, LayoutDashboard, ClipboardList, Radar } from "lucide-react";

export function Nav({ publicDemo = false, showOperator = false }: { publicDemo?: boolean; showOperator?: boolean } = {}) {
  const path = usePathname();
  return <header className="topbar">
    <div className="shell nav-inner">
      <Link href="/" className="brand"><span className="brand-icon"><Radar size={22} /></span>Civic<span>Scan</span></Link>
      <nav aria-label="Main navigation">
        {[
          { href: "/dashboard", label: "Dashboard", Icon: LayoutDashboard },
          { href: "/scan", label: "Scan", Icon: ScanLine },
          { href: "/reports", label: "Reports", Icon: ClipboardList },
          ...(showOperator ? [{ href: "/operator", label: "Operator", Icon: LockKeyhole }] : []),
        ].filter(({ href }) => !publicDemo || href !== "/scan").map(({ href, label, Icon }) => <Link key={href} href={href} className={href === "/operator" ? "operator-nav" : undefined} aria-label={href === "/operator" ? label : undefined} aria-current={path === href ? "page" : undefined}><Icon size={17} /><span>{label}</span></Link>)}
      </nav>
    </div>
  </header>;
}
