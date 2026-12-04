// Top X%: fixed tiers on score = prompts × active days (spec §16). Thresholds are published, not percentiles.
export const TIERS = [
  { top: 1,  min: 1_000_000, power: 'Swarm Commander',  line: 'You don’t code. You conduct.' },
  { top: 5,  min: 300_000,   power: 'Fleet Admiral',    line: 'Your agents work shifts.' },
  { top: 10, min: 100_000,   power: 'Agent Wrangler',   line: 'Many agents, one lasso.' },
  { top: 25, min: 20_000,    power: 'Prompt Smith',     line: 'You forge prompts daily.' },
  { top: 50, min: 3_000,     power: 'Pair Programmer',  line: 'Two heads, one keyboard.' },
  { top: 80, min: 0,         power: 'Side Quester',     line: 'Agents on the weekend, legend in the making.' },
];

/** → { score, top, label, power } (line is extra, used by the agentClass award, not in wrapped.tier) */
export function tierFor(prompts, activeDays) {
  const score = Math.max(0, Math.round((prompts || 0) * (activeDays || 0)));
  const t = TIERS.find(t => score >= t.min);
  return { score, top: t.top, label: `Top ${t.top}%`, power: t.power, line: t.line };
}
