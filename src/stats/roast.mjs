// The roast: one line, ≤ 12 words, always citing real numbers from this wrap.
// Built-in = deterministic templates over the awards; optional = the user's own agent writes it from the totals.

const val = (w, id) => (w.awards || []).find(a => a.id === id)?.value ?? null;
const num = s => s == null ? null : String(s).match(/[\d][\d,.]*[kKMB]?/)?.[0] ?? null;

// each template needs the awards it names; first one whose inputs all exist wins (order = funniest first)
const TEMPLATES = [
  [['politeness', 'ctrlZ'], (p, u) => `${p} pleases and ${u} undos. Polite, but never quite sure.`],
  [['politeness', 'backseat'], (p, e) => `${p} pleases, ${e} interruptions. Polite until it mattered.`],
  [['youreRight', 'prompts'], (r, p) => `${p} prompts and it said you were right ${r} times.`],
  [['tokens', 'streak'], (t, s) => `${t} tokens, ${s} straight. Your agent needs a holiday.`],
  [['marathon', 'sessions'], (m, s) => `${s} sessions, one lasted ${m}. Touch grass occasionally.`],
  [['prompts'], p => `${p} prompts. Somebody had a busy year.`],
];

/** deterministic built-in roast; null if the wrap is empty */
export function builtInRoast(w) {
  for (const [ids, fn] of TEMPLATES) {
    const vals = ids.map(id => num(val(w, id)));
    if (vals.every(Boolean)) return fn(...vals);
  }
  return null;
}

/** every number in the roast must appear in this wrap's awards or totals */
export function roastNumbersOk(w, roast) {
  const hay = JSON.stringify(w.awards || []) + JSON.stringify(w.totals || {});
  const nums = String(roast || '').match(/\d[\d,.]*/g) || [];
  return nums.every(n => { const t = n.replace(/[.,]$/, ''); return hay.includes(t) || hay.includes(t.replace(/[,.]/g, '')); });
}

export const roastOk = (w, r) => !!r && r.split(/\s+/).length <= 14 && /\d/.test(r) && roastNumbersOk(w, r);

/** the prompt we give the user's own agent: totals only, never prompts or transcripts */
export function agentPrompt(w) {
  const facts = (w.awards || []).filter(a => !['wordOfYear', 'skill', 'mostResumed'].includes(a.id)).map(a => `${a.label}: ${a.value}${a.detail ? ` (${a.detail})` : ''}`).join('\n');
  return `Write ONE roast line about this developer's year with AI coding agents.
Rules: at most 12 words; cite at least one number copied exactly from the facts; roast habits, never the person; no project names, no health, money troubles or identity; funny, warm, a little savage. Reply with the line only.

Facts:
${facts}`;
}
