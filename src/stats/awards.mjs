// Awards (CONTRACT §4). Each award = { id, label, value, detail, source }, values are display strings.
// An award whose data is unknown (null) is omitted, never invented.

export const AWARD_IDS = ['harness', 'model', 'tokens', 'spendings', 'prompts', 'sessions', 'streak', 'marathon', 'swarm',
  'peakHour', 'politeness', 'backseat', 'lines', 'mostResumed', 'wordOfYear', 'agentClass', 'tier', 'skill', 'tool', 'rateLimits', 'atOnce',
  'age', 'twin', 'youreRight', 'modelRace', 'caps', 'screenshots', 'compactions', 'prs', 'ctrlZ', 'roast'];

export const num = n => Math.round(n).toLocaleString('en-US');
/** 3 significant digits with K / M / B / T: 67186477338 → 67.2B, 1071182 → 1.07M, 29429 → 29.4K */
export function compact(n) {
  const a = Math.abs(n);
  for (const [d, s] of [[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K']]) {
    if (a >= d * 0.9995) { const v = n / d; return (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)).replace(/\.?0+$/, '') + s; }
  }
  return String(Math.round(n));
}
export const pctOf = (a, b) => `${Math.round(100 * a / b)}%`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const shortDate = d => `${MONTHS[+d.slice(5, 7) - 1]} ${+d.slice(8, 10)}`;
const has = v => v != null && !(typeof v === 'number' && !Number.isFinite(v));

/**
 * ctx: the merged aggregate built by index.mjs (see buildWrapped) plus the finished wrapped sections.
 */
export function buildAwards(ctx) {
  const { w, m } = ctx;   // w = wrapped (totals, harnesses, models, tier, age, twin, spendings, roast), m = merged facts
  const out = [];
  const add = (id, label, value, detail, source) => { if (has(value) && value !== '') out.push({ id, label, value: String(value), detail: detail || '', source }); };

  const h0 = w.harnesses[0];
  if (h0 && h0.prompts > 0) add('harness', 'Harness of the Year', h0.label, `${Math.round(h0.share * 100)}% of prompts`, 'prompts per harness');

  const m0 = w.models[0];
  if (m0 && m0.tokens > 0) add('model', 'Model of the Year', m0.label, `${Math.round(m0.share * 100)}% of tokens`, 'tokens per model');

  if (w.totals.tokens) add('tokens', 'Tokens', compact(w.totals.tokens),
    w.totals.cacheShare != null ? `${Math.round(w.totals.cacheShare * 100)}% re-read from cache` : '', 'usage, de-duplicated');

  const s = w.spendings;
  if (s && s.usd != null) {
    const value = s.usd === 0 ? '$0' : `≈ $${s.usd >= 1000 ? compact(s.usd) : num(s.usd)}`;
    const detail = s.usd === 0 ? 'ran local' : `$${num(s.perDay)}/day at API list prices${s.priceDate ? ', ' + MONTHS[+s.priceDate.slice(5, 7) - 1] + ' ' + s.priceDate.slice(0, 4) : ''}`;
    add('spendings', 'Spendings', value, detail, 'tokens × list price');
  }

  if (w.totals.prompts) add('prompts', 'Prompts', num(w.totals.prompts), `across ${w.harnesses.filter(h => h.prompts > 0).length} harness${w.harnesses.filter(h => h.prompts > 0).length === 1 ? '' : 'es'}`, 'typed prompts');

  if (m.maxConcurrent > 1) add('atOnce', 'Agents at once', `${num(m.maxConcurrent)}`, 'sessions + subagents working together', 'thread timestamps');
  if (w.totals.sessions) add('sessions', 'Sessions', num(w.totals.sessions), m.maxConcurrent ? `up to ${m.maxConcurrent} at once` : '', 'session files');

  const st = w.totals.streak;
  if (st && st.days) add('streak', 'Streak', `${st.days} day${st.days === 1 ? '' : 's'}`, st.days > 1 ? `${shortDate(st.from)} – ${shortDate(st.to)}` : shortDate(st.from), 'active days');

  if (m.longest) add('marathon', 'Marathon', `${num(m.longest.activeHours)} h`, 'one session, active time', 'idle gaps excluded');

  if (w.totals.subagents) add('swarm', 'Swarm', `${num(w.totals.subagents)} agents`,
    w.totals.sessions ? `${(w.totals.subagents / w.totals.sessions).toFixed(1)} per session` : 'subagents spawned', 'subagent spawns');

  const hours = m.hours, hTot = hours ? hours.reduce((a, b) => a + b, 0) : 0;
  if (hTot) {
    const peak = hours.indexOf(Math.max(...hours));
    add('peakHour', 'Peak hour', `${String(peak).padStart(2, '0')}:00`, `${pctOf(hours.slice(0, 5).reduce((a, b) => a + b, 0), hTot)} after midnight`, 'prompt times');
  }

  if (m.please != null && w.totals.prompts) add('politeness', 'Politeness', `${num(m.please)}× please`,
    `${pctOf(m.please, w.totals.prompts)} of prompts${m.thanks ? `, ${num(m.thanks)}× thanks` : ''}`, 'prompt text, counted locally');

  if (m.interrupts != null) add('backseat', 'Backseat driver', `${num(m.interrupts)}× Esc`, 'interrupted mid-answer', 'interrupt markers');

  if (m.lines && m.lines.added != null) add('lines', 'Lines written', compact(m.lines.added),
    `+${compact(m.lines.added)} / −${compact(m.lines.removed || 0)}`, 'edit diffs');

  if (m.mostResumed) add('mostResumed', 'Most resumed', `${m.mostResumed.days} days`, 'one session, back again and again', 'session days');

  const word = top(m.words), phrase = top(m.phrases);
  if (word) add('wordOfYear', 'Word of the Year', `“${word[0]}”`, phrase ? `phrase: “${phrase[0]}”` : `in ${num(word[1])} prompts`, 'prompt words');

  if (w.tier) {
    add('agentClass', 'Agent class', w.tier.power, ctx.tierLine || '', 'tier');
    add('tier', 'Top X%', w.tier.label, `score ${num(w.tier.score)}`, 'prompts × active days');
  }

  const sk = top(m.skills), mcp = top(m.mcp);
  if (sk) add('skill', 'Skill of the Year', sk[0], `in ${num(sk[1])} conversation${sk[1] === 1 ? '' : 's'}`, 'skill uses, once per conversation');
  else if (mcp) add('skill', 'Skill of the Year', mcp[0], `${num(mcp[1])} MCP calls`, 'MCP calls');

  // Tool of the Year
  const tools = mergeTools(m.tools);
  const tl = top(tools);
  if (tl) add('tool', 'Tool of the Year', tl[0], `${num(tl[1])} calls`, 'tool calls, merged across harnesses');

  if (m.rateLimits) add('rateLimits', 'Limits reached', `${num(m.rateLimits.hits)} hit${m.rateLimits.hits === 1 ? '' : 's'}`,
    m.rateLimits.days ? `on ${m.rateLimits.days}+ days · plan maxed` : 'plan maxed', 'limit messages');

  if (w.age) add('age', 'Agentic Age', w.age.years, w.age.why.join(' · '), 'rule table');
  if (w.twin) add('twin', 'Agent Twin', w.twin.name, `${w.twin.match}% match · ${w.twin.why}`, 'rule table');

  if (m.assistant && m.assistant.youreRight != null) add('youreRight', '“You’re right”', `${num(m.assistant.youreRight)}×`,
    m.assistant.absolutelyRight ? `${num(m.assistant.absolutelyRight)} absolutely` : '', 'assistant text');

  if (ctx.raceWinners && ctx.raceWinners.length) {
    const lbl = ctx.raceWinners, first = lbl.map(l => l.split(' ')[0]);
    const same = first.every(f => f === first[0]) && lbl.every(l => l.includes(' '));
    add('modelRace', 'Model race', (same ? lbl.map(l => l.slice(first[0].length + 1)) : lbl).join(' → '), 'monthly #1 by tokens', 'tokens per month');
  }

  if (m.caps != null) add('caps', 'ALL CAPS', `${num(m.caps)}×`, '', 'prompt text');
  if (m.images != null) add('screenshots', 'Screenshots', num(m.images), 'pasted', 'image blocks');
  if (m.compactions != null) add('compactions', 'Compactions', num(m.compactions), '', 'compact events');

  const x = ctx.extras;
  if (x && x.prs && x.prs.total != null) {
    const agentPrs = Object.values(x.prs.byAgent || {}).reduce((a, b) => a + b, 0);
    const commits = x.commits ? Object.values(x.commits.coAuthored || {}).reduce((a, b) => a + b, 0) : 0;
    add('prs', 'Shipped', `${num(agentPrs)} PRs`, commits ? `${num(commits)} co-authored commits` : `of ${num(x.prs.total)} PRs`, 'git + gh');
  } else if (x && x.commits) {
    const commits = Object.values(x.commits.coAuthored || {}).reduce((a, b) => a + b, 0);
    if (commits) add('prs', 'Shipped', `${num(commits)} commits`, 'co-authored by agents', 'git log');
  }

  const gu = m.gitUndos ? Object.values(m.gitUndos).reduce((a, b) => a + b, 0) : null;
  const undoParts = [gu, m.rewinds, m.undoAsks].filter(v => v != null);
  if (undoParts.length) {
    const total = undoParts.reduce((a, b) => a + b, 0);
    const big = x && x.reverts && x.reverts.biggestLines ? `biggest cleanup ${num(x.reverts.biggestLines)} lines` : '';
    add('ctrlZ', 'Ctrl+Z Award', `${num(total)} undos`, big, 'git undos + rewinds + asks');
  }

  if (w.roast) add('roast', 'Roast', `“${w.roast}”`, 'written by your agent', 'wrapped.json');
  return out;
}

function top(map) {
  if (!map) return null;
  let best = null;
  for (const [k, v] of Object.entries(map)) if (v > 0 && (!best || v > best[1])) best = [k, v];
  return best;
}

// same tool under different harness names counts once (Bash / exec / bash / run_shell_command …)
const TOOL = { bash: 'Bash', exec: 'Bash', shell: 'Bash', local_shell: 'Bash', run_shell_command: 'Bash', exec_command: 'Bash', terminal: 'Bash',
  read: 'Read', read_file: 'Read', view: 'Read', edit: 'Edit', multiedit: 'Edit', str_replace: 'Edit', apply_patch: 'Edit', replace: 'Edit', write: 'Write', write_file: 'Write',
  grep: 'Grep', search: 'Grep', glob: 'Glob', websearch: 'WebSearch', web_search: 'WebSearch', webfetch: 'WebFetch', web_fetch: 'WebFetch', agent: 'Agent', task: 'Agent', spawn_agent: 'Agent', send_message: 'SendMessage', sendmessage: 'SendMessage', todowrite: 'TodoWrite', todo_write: 'TodoWrite' };
export function mergeTools(t) { const out = {}; for (const [k, v] of Object.entries(t || {})) { const n = TOOL[k.toLowerCase()] || k; out[n] = (out[n] || 0) + v; } return out; }
