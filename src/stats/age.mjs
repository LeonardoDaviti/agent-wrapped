// Agentic Age (spec §17, draft rule the owner edits). Deterministic, no LLM.
// start 30
//   −2   per 10 pts of late-night share (22:00–05:00) above 10 %
//   +0.5 per word of median prompt above 10 (max +10)
//   −1   per 10 pts of prompts under 5 words
//   −1   per 10 pts of weekend share above 20 %
//   +1   per 10 days of longest streak
//   +1   per 10 pts of "please" share
// Terms are continuous (no per-term rounding); the sum is rounded once, then clamped to 18–80.
// Owner 2026: 30 −2.05 +3.5 −2.13 −0.19 +3.5 +1.92 = 34.55 → 35.

const pct = x => Math.round(x * 100);

/**
 * p = { lateShare, medianWords, shortShare, weekendShare, streakDays, pleaseShare } (shares 0–1; null = unknown, term skipped)
 * → { years, why: [chip…], raw, terms: [{ key, delta, chip }] } or null when nothing is known
 */
export function agenticAge(p) {
  if (!p) return null;
  const terms = [];
  const add = (key, v, delta, chip) => { if (v != null && Number.isFinite(v)) terms.push({ key, delta, chip }); };
  add('late', p.lateShare, -2 * Math.max(0, p.lateShare * 100 - 10) / 10, `${pct(p.lateShare)}% after 22:00`);
  add('words', p.medianWords, Math.min(10, 0.5 * Math.max(0, p.medianWords - 10)), `${Math.round(p.medianWords)}-word prompts`);
  add('short', p.shortShare, -1 * (p.shortShare * 100) / 10, `${pct(p.shortShare)}% under 5 words`);
  add('weekend', p.weekendShare, -1 * Math.max(0, p.weekendShare * 100 - 20) / 10, `${pct(p.weekendShare)}% on weekends`);
  add('streak', p.streakDays, (p.streakDays || 0) / 10, `${p.streakDays}-day streak`);
  add('please', p.pleaseShare, (p.pleaseShare * 100) / 10, `${pct(p.pleaseShare)}% please`);
  if (!terms.length) return null;
  const raw = 30 + terms.reduce((a, t) => a + t.delta, 0);
  const years = Math.min(80, Math.max(18, Math.round(raw)));
  // chips: the four terms that moved the age most; ties keep rule order
  const why = [...terms].map((t, i) => ({ ...t, i })).filter(t => Math.abs(t.delta) >= 0.05)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || a.i - b.i).slice(0, 4)
    .sort((a, b) => a.i - b.i).map(t => t.chip);
  return { years, why, raw: Math.round(raw * 100) / 100, terms: terms.map(t => ({ key: t.key, delta: Math.round(t.delta * 100) / 100, chip: t.chip })) };
}
