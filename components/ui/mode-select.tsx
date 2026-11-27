"use client";

import { FlaskConical, Radio } from "lucide-react";
import type { Mode } from "@/lib/contracts";

export function ModeSelect({ value, onChange, disabled }: { value: Mode; onChange: (mode: Mode) => void; disabled?: boolean }) {
  return <div className="switch" aria-label="Data mode">
    <button type="button" disabled={disabled} aria-pressed={value === "demo"} onClick={() => onChange("demo")}><FlaskConical size={15} /> Demo</button>
    <button type="button" disabled={disabled} aria-pressed={value === "live"} onClick={() => onChange("live")}><Radio size={15} /> Live</button>
  </div>;
}
