// Agent Twin (spec §17, draft archetypes). First match wins; Swarm Conductor is skipped when the
// agent class already is a swarm (top tier "Swarm Commander").
// Match % = 60 + 10 × (value − threshold) / threshold, rounded, capped at 99 (Tinkerer = 60).
// Owner 2026: The Marathoner, 60 + 10 × (197.85 − 48) / 48 = 91.2 → 91.

const N = n => Math.round(n).toLocaleString('en-US');
const pct = x => Math.round(x * 100);
const match = (v, t) => Math.min(99, Math.max(60, Math.round(60 + 10 * (v - t) / t)));

export const ARCHETYPES = [
  { name: 'The Swarm Conductor', test: p => !/swarm/i.test(p.agentClass || '') && p.subagentsPerSession != null && p.subagentsPerSession > 2,
    match: p => match(p.subagentsPerSession, 2), why: p => `${p.subagentsPerSession.toFixed(1)} subagents per session` },
  { name: 'The Night Architect', test: p => p.lateShare != null && p.lateShare > 0.30,
    match: p => match(p.lateShare, 0.30), why: p => `${pct(p.lateShare)}% after 22:00` },
  { name: 'The Polite Perfectionist', test: p => p.pleaseShare != null && p.medianWords != null && p.pleaseShare > 0.25 && p.medianWords > 20,
    match: p => Math.min(match(p.pleaseShare, 0.25), match(p.medianWords, 20)), why: p => `${pct(p.pleaseShare)}% please, ${Math.round(p.medianWords)}-word prompts` },
  { name: 'The Speedrunner', test: p => p.shortShare != null && p.shortShare > 0.40,
    match: p => match(p.shortShare, 0.40), why: p => `${pct(p.shortShare)}% of prompts under 5 words` },
  { name: 'The Marathoner', test: p => p.longestActiveHours != null && p.longestActiveHours > 48,
    match: p => match(p.longestActiveHours, 48), why: p => `${N(p.longestActiveHours)} h in one session` },
  { name: 'The Harness Hopper', test: p => (p.harnessShares || []).filter(s => s >= 0.10).length >= 3,
    match: p => match((p.harnessShares || []).filter(s => s >= 0.10).length, 3), why: p => `${(p.harnessShares || []).filter(s => s >= 0.10).length} harnesses, each ≥ 10%` },
  { name: 'The Shipper', test: p => p.coAuthoredCommits != null && p.coAuthoredCommits > 1000,
    match: p => match(p.coAuthoredCommits, 1000), why: p => `${N(p.coAuthoredCommits)} agent co-authored commits` },
  { name: 'The Tinkerer', test: () => true, match: () => 60, why: () => 'a bit of everything' },
];

/**
 * p = { agentClass, subagentsPerSession, lateShare, pleaseShare, medianWords, shortShare,
 *       longestActiveHours, harnessShares: [0–1…], coAuthoredCommits }  (null = unknown → rule skipped)
 * → { name, match, why }
 */
export function agentTwin(p) {
  if (!p) return null;
  const a = ARCHETYPES.find(a => a.test(p));
  return { name: a.name, match: a.match(p), why: a.why(p) };
}
