// The roast is written by the user's own agent (see SKILL.md). We only check it cites numbers that exist in this wrap.
export function roastNumbersOk(w, roast) {
  const hay = JSON.stringify(w.awards || []) + JSON.stringify(w.totals || {}) + JSON.stringify(w.compare?.options || []) + JSON.stringify(w.busiest || {}) + JSON.stringify(w.top5 || {});
  const nums = String(roast || '').match(/\d[\d,.]*/g) || [];
  return nums.every(n => { const t = n.replace(/[.,]$/, ''); return hay.includes(t) || hay.includes(t.replace(/[,.]/g, '')); });
}
