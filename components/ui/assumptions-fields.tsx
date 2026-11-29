import { useId } from "react";
import type { Assumptions } from "@/lib/contracts";

export const assumptionFields = [
  { key: "accessibility", label: "Accessibility impact (0–1)", max: 1, step: "any" },
  { key: "confidence", label: "Estimate confidence (0–1)", max: 1, step: "any" },
] as const;

/** Illustrative team guide for the accessibility impact assumption. Not a validated scale. */
export const accessibilityRubric = [
  { value: 0, meaning: "No effect on navigating without sight" },
  { value: 0.25, meaning: "Detectable with a cane and easy to pass" },
  { value: 0.5, meaning: "Forces a detour or unexpected contact" },
  { value: 0.75, meaning: "Likely trip or collision, or loss of guidance such as blocked tactile paving" },
  { value: 1, meaning: "Undetectable with a cane (head height) or blocks the route" },
] as const;

export function AssumptionsFields({ values }: { values: Assumptions }) {
  const guide = useId();
  return <>
    <div className="form-grid">{assumptionFields.map(({ key, label, max, step }) => <label key={key}>{label}<input name={key} type="number" min={0} max={max} step={step} defaultValue={values[key]} required
      aria-describedby={key === "accessibility" ? guide : undefined} /></label>)}</div>
    <div id={guide} className="rubric">
      <p className="small"><strong>Accessibility impact guide</strong> · an illustrative team assumption, not a validated scale. Use values in between when needed.</p>
      <ul>{accessibilityRubric.map(({ value, meaning }) => <li key={value}><b>{value}</b> {meaning}</li>)}</ul>
    </div>
  </>;
}

/**
 * Reads the editable assumptions. Time-lost inputs (people per day, delay, days per year) are no longer
 * shown or scored; their stored values are carried over from `base` so the report still validates.
 */
export function readAssumptions(form: FormData, base: Assumptions): Assumptions {
  return { ...base, accessibility: Number(form.get("accessibility")), confidence: Number(form.get("confidence")) };
}
