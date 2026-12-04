// Spendings: what the year's tokens cost at API list prices (src/data/prices.json).
// Local models are $0, unknown models are "unpriced" (never guessed).
import { readFileSync } from 'node:fs';

export const PRICES = JSON.parse(readFileSync(new URL('../data/prices.json', import.meta.url), 'utf8'));

/** canonical model id: lowercase, no provider/region prefix, no [1m] / :0 / -v1 / date suffix, aliases resolved */
export function normalizeModel(id, prices = PRICES) {
  let s = String(id || '').trim().toLowerCase();
  s = s.replace(/\[[^\]]*\]/g, '');                              // claude-opus-5-5[1m]
  s = s.replace(/^(?:[a-z]{2}\.)?(?:anthropic|openai|mistral|mistralai)[./]/, ''); // us.anthropic.claude-…, openai/gpt-…
  s = s.replace(/-v\d+(?::\d+)?$/, '');                          // bedrock -v1:0
  s = s.replace(/@\d{8}$/, '').replace(/-\d{8}$/, '');           // vertex @20251001, -20251001
  return prices.aliases?.[s] || s;
}

/** true for open-weight models that ran on the user's machine */
export function isLocal(id, fact = {}, prices = PRICES) {
  if (fact.local === true || fact.provider === 'local') return true;
  if (fact.provider && fact.provider !== 'local') return false;
  const bare = String(id).toLowerCase().split('/').pop();
  return (prices.local?.patterns || []).some(p => new RegExp(p).test(bare));
}

/** friendly label: price table label, else built from the id */
export function modelLabel(id, prices = PRICES) {
  const n = normalizeModel(id, prices);
  if (prices.models[n]?.label) return prices.models[n].label;
  if (prices.labels?.[n]) return prices.labels[n];
  let m = n.match(/^claude-([a-z]+)-(\d+)(?:-(\d+))?$/);
  if (m) return `${cap(m[1])} ${m[2]}${m[3] ? '.' + m[3] : ''}`;
  m = n.match(/^claude-(\d+)(?:-(\d+))?-([a-z]+)$/);              // claude-3-5-sonnet
  if (m) return `${cap(m[3])} ${m[1]}${m[2] ? '.' + m[2] : ''}`;
  m = n.match(/^gpt-([\d.]+)(?:-(.+))?$/);
  if (m) return `GPT-${m[1]}${m[2] ? ' ' + m[2].split('-').map(cap).join(' ') : ''}`;
  const bare = n.split('/').pop().replace(/:free$/, '').replace(/:/, '-');
  m = bare.match(/^(qwen|qwopus|gemma|llama|lfm|nemotron|deepseek|devstral|mistral|glm)[-]?([\d.]+)?(?:-(.+))?$/);
  if (m) {
    const fam = { qwen: 'Qwen', qwopus: 'Qwopus', gemma: 'Gemma', llama: 'Llama', lfm: 'LFM', nemotron: 'Nemotron', deepseek: 'DeepSeek', devstral: 'Devstral', mistral: 'Mistral', glm: 'GLM' }[m[1]];
    const sep = /^(gemma|llama|devstral|mistral|deepseek)$/.test(m[1]) ? ' ' : '';
    const rest = (m[3] || '').split('-').filter(Boolean).map(w => /^\d+(\.\d+)?b$/.test(w) ? w.toUpperCase() : /^a\d+b$/.test(w) ? w.toUpperCase() : cap(w)).join(' ');
    return [fam + (m[2] ? sep + m[2] : ''), rest].filter(Boolean).join(' ');
  }
  return bare.split(/[-_]/).map(cap).join(' ');
}
const cap = w => w ? w[0].toUpperCase() + w.slice(1) : w;

const tokensOf = t => (t.input || 0) + (t.output || 0) + (t.cacheRead || 0) + (t.cacheWrite || 0);

/** usd for one model's token counts at a price row (per 1M) */
export function priceTokens(t, p) {
  return ((t.input || 0) * p.input + (t.output || 0) * p.output + (t.cacheWrite || 0) * p.cacheWrite + (t.cacheRead || 0) * p.cacheRead) / 1e6;
}

/**
 * models: { id: { input, output, cacheRead, cacheWrite, ... } } (already merged across harnesses)
 * days: calendar days the year covers so far (for perDay)
 * → { usd, perDay, priceDate, unpriced, local, byModel, perModel: { id: usd|null } }
 */
export function spendings(models, { days = 365, prices = PRICES } = {}) {
  const perModel = {}, unpriced = [], local = [], rows = [], dates = [];
  let usd = 0, priced = 0;
  for (const [id, t] of Object.entries(models || {})) {
    const tokens = tokensOf(t);
    if (!tokens) continue;
    const n = normalizeModel(id, prices), p = prices.models[n];
    if (p) {
      const v = priceTokens(t, p);
      perModel[id] = v; usd += v; priced++; dates.push(p.date);
      rows.push({ label: p.label, usd: v, tokens });
    } else if (isLocal(id, t, prices)) {
      perModel[id] = 0; local.push(id);
      rows.push({ label: modelLabel(id, prices) + ' (local)', usd: 0, tokens });
    } else {
      perModel[id] = null; unpriced.push(id);
      rows.push({ label: modelLabel(id, prices), usd: null, tokens });
    }
  }
  // merge rows that share a label (e.g. two ids that normalise to the same model)
  const byLabel = new Map();
  for (const r of rows) {
    const o = byLabel.get(r.label);
    if (o) { o.tokens += r.tokens; o.usd = o.usd == null || r.usd == null ? (o.usd ?? r.usd) : o.usd + r.usd; }
    else byLabel.set(r.label, { ...r });
  }
  const byModel = [...byLabel.values()]
    .map(r => ({ label: r.label, usd: r.usd == null ? null : Math.round(r.usd), tokens: r.tokens }))
    .sort((a, b) => (b.usd ?? -1) - (a.usd ?? -1) || b.tokens - a.tokens);
  const total = priced || local.length ? Math.round(usd) : null;
  return {
    usd: total,
    perDay: total == null ? null : Math.round(total / Math.max(1, days)),
    priceDate: dates.length ? dates.sort()[0] : null,
    unpriced: [...new Set(unpriced)],
    local: [...new Set(local)],
    byModel,
    perModel,
  };
}
