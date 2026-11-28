import type { InfrastructureReport } from "@/lib/contracts";
export const categoryLabel: Record<InfrastructureReport["category"], string> = {
  pothole: "Pothole", "uneven-road": "Uneven road", "damaged-sidewalk": "Damaged sidewalk", "accessibility-obstacle": "Accessibility obstacle", other: "Other",
};
export const sourceLabel: Record<InfrastructureReport["source"], string> = {
  manual: "Manual report", synthetic: "Synthetic demo", "image-analysis": "Prototype pixel check · verify on site",
};
export const severityColor = { low: "#58d6b3", moderate: "#eac05f", high: "#ff9b63", critical: "#fb718b" };
export const fmt = (value: number, digits = 1) => new Intl.NumberFormat("en", { maximumFractionDigits: digits }).format(value);
/** Formats a 0–1 weight as a whole percentage. */
export const percent = (weight: number) => `${Math.round(weight * 100)}%`;
