import type { Assumptions } from "@/lib/contracts";

export const assumptionFields = [
  { key: "peoplePerDay", label: "Affected people per day", max: 1e7, step: 1 },
  { key: "delaySeconds", label: "Average delay (seconds)", max: 86400, step: "any" },
  { key: "daysPerYear", label: "Affected days per year", max: 366, step: 1 },
  { key: "accessibility", label: "Accessibility impact (0–1)", max: 1, step: "any" },
  { key: "confidence", label: "Estimate confidence (0–1)", max: 1, step: "any" },
] as const;

export function AssumptionsFields({ values }: { values: Assumptions }) {
  return <div className="form-grid">{assumptionFields.map(({ key, label, max, step }) => <label key={key}>{label}<input name={key} type="number" min={0} max={max} step={step} defaultValue={values[key]} required /></label>)}</div>;
}

export function readAssumptions(form: FormData): Assumptions {
  return {
    peoplePerDay: Number(form.get("peoplePerDay")), delaySeconds: Number(form.get("delaySeconds")),
    daysPerYear: Number(form.get("daysPerYear")), accessibility: Number(form.get("accessibility")), confidence: Number(form.get("confidence")),
  };
}
