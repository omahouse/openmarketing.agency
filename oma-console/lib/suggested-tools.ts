/** Tools a campaign could add so OMA can measure what its monitoring plan can't yet, read from the plan's gaps. */

/** The tool a gap names, from reasons such as "Needs Google Analytics" or "Needs Reddit connected". */
export function gapTool(reason: string) {
  return /^needs\s+(?:a\s+|an\s+|the\s+)?(.+?)(?:\s+connected|\s+access|\s+account)?\.?$/i.exec(reason.trim())?.[1]?.trim() || null;
}

/** Each tool the gaps name, once, with the measures it would unlock, in the plan's order. */
export function suggestedFromGaps(gaps: { label: string; reason: string }[], has: (name: string) => boolean) {
  const byTool = new Map<string, { name: string; measures: string[] }>();
  for (const gap of gaps) {
    const name = gapTool(gap.reason);
    if (!name || has(name)) continue;
    const key = name.toLowerCase();
    const entry = byTool.get(key) ?? { name, measures: [] };
    entry.measures.push(gap.label);
    byTool.set(key, entry);
  }
  return [...byTool.values()];
}
