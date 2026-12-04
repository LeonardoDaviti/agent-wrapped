// Top X%: fixed tiers on score = prompts × active days (spec §16). Thresholds are published, not percentiles.
export const TIERS = [
  { top: 1,  min: 1_000_000, power: 'Tokenmaxxer',       line: 'Limits are a suggestion.' },
  { top: 5,  min: 300_000,   power: 'Vibe Engineer',     line: 'Vibes, but with tests.' },
  { top: 10, min: 100_000,   power: 'Cracked Vibecoder', line: 'Ships first, reads the diff later.' },
  { top: 25, min: 20_000,    power: 'Vibecoder',         line: 'Accept all. Pray.' },
  { top: 50, min: 3_000,     power: 'Prompt Enjoyer',    line: 'Two heads, one keyboard.' },
  { top: 80, min: 0,         power: 'Vibe Tourist',      line: 'Just here for the vibes.' },
];
// past this many tokens (all of them, cache included) the class is the meme itself
export const UNLIMITED = { tokens: 200_000_000_000, power: 'Unlimited Tokens', line: 'Rate limits fear you.' };

/** → { score, top, label, power } (line is extra, used by the agentClass award, not in wrapped.tier) */
export function tierFor(prompts, activeDays, tokens = 0) {
  const score = Math.max(0, Math.round((prompts || 0) * (activeDays || 0)));
  const t = TIERS.find(t => score >= t.min);
  const c = tokens >= UNLIMITED.tokens ? UNLIMITED : t;
  return { score, top: t.top, label: `Top ${t.top}%`, power: c.power, line: c.line };
}
