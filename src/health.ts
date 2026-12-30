export const defaults = {
  pass: 95,
  failed: 2,
  skipped: 5,
  excluded: 5,
  hours: 24,
};
export type Rules = typeof defaults;
export const labels = {
  pass: "Minimum pass rate (%)",
  failed: "Maximum failed",
  skipped: "Maximum skipped",
  excluded: "Maximum excluded",
  hours: "Maximum age (hours)",
};
export const counts = ["passed", "failed", "skipped", "excluded"] as const;
export type Run = Record<(typeof counts)[number], number> & {
  id: string;
  project: string;
  portfolio: string;
  team: string;
  environment: string;
  trigger: string;
  completed: number | null;
  execution: string;
  report: string;
};
export function latest(runs: Run[], environment: string) {
  const result = new Map<string, Run>();
  for (const r of runs)
    if (
      r.environment === environment &&
      r.completed !== null &&
      r.completed > (result.get(r.project)?.completed ?? -Infinity)
    )
      result.set(r.project, r);
  return [...result.values()];
}
export function evaluate(r: Run, t: Rules, now: number) {
  const total = r.passed + r.failed;
  const rate = total ? (100 * r.passed) / total : null;
  const reasons: string[] = [];
  if (rate === null) reasons.push("No tests ran");
  else if (rate < t.pass) reasons.push("Pass rate below " + t.pass + "%");
  for (const k of ["failed", "skipped", "excluded"] as const)
    if (r[k] > t[k]) reasons.push(r[k] + " " + k + " (max " + t[k] + ")");
  if (!r.completed || now - r.completed > 3600000 * t.hours)
    reasons.push("Older than " + t.hours + "h");
  return { rate, reasons };
}
