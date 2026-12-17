// Leaderboard Wrapped (site/leaderboard-wrapped.html): the board's own year in review, built from leaderboard/players.json.
// Static HTML, full-height slides that snap; each slide plays once when it scrolls in (no idle loops).
import { logos } from './render.mjs';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const big = n => n >= 1e12 ? (n / 1e12).toFixed(2) + 'T' : n >= 1e9 ? (n / 1e9).toFixed(1) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : Math.round(n).toLocaleString('en-US');
const NAMES = { 'claude-code': 'Claude Code', codex: 'Codex', cursor: 'Cursor', 'gemini-cli': 'Gemini CLI', 'qwen-code': 'Qwen Code', opencode: 'OpenCode', pi: 'Pi', openclaw: 'OpenClaw', antigravity: 'Antigravity', 'mistral-vibe': 'Mistral Vibe' };
const COLOR = { 'claude-code': '#d77757', codex: '#3b5bfd', cursor: '#ededed', 'gemini-cli': '#8ab4f8', 'qwen-code': '#8ab4f8', opencode: '#fab283', pi: '#6a9fcc', openclaw: '#ff4d4d', antigravity: '#8ab4f8', 'mistral-vibe': '#ff8204' };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
// one book ≈ 120k words ≈ 160k tokens; the shelf comparison for everyone's tokens together
const BOOK = 160000;

/** everything the slides say, from the board alone (pure; tested) */
export function boardFacts(board, now = new Date()) {
  const P = [...(board.players || [])].filter(p => p.year === board.year).sort((a, b) => b.tokens - a.tokens);
  const sum = k => P.reduce((a, p) => a + (+p[k] || 0), 0);
  const tokens = sum('tokens');
  const byH = {};
  for (const p of P) { const h = NAMES[p.harness] ? p.harness : 'other'; (byH[h] ||= { id: h, tokens: 0, players: 0 }); byH[h].tokens += p.tokens; byH[h].players++; }
  const harnesses = Object.values(byH).sort((a, b) => b.tokens - a.tokens).map(h => ({ ...h, label: NAMES[h.id] || 'Other', share: tokens ? h.tokens / tokens : 0 }));
  const streak = [...P].sort((a, b) => (b.streak || 0) - (a.streak || 0))[0] || null;
  const days = [...P].sort((a, b) => (b.days || 0) - (a.days || 0))[0] || null;
  // closest race: the smallest gap between two neighbours, relative to the one behind
  let race = null;
  for (let i = 0; i + 1 < P.length; i++) { const g = (P[i].tokens - P[i + 1].tokens) / P[i + 1].tokens; if (!race || g < race.gap) race = { a: P[i], b: P[i + 1], rank: i + 1, gap: g, diff: P[i].tokens - P[i + 1].tokens }; }
  // seasons: each month's #1 (only players whose wraps carry months)
  const curM = board.year === now.getUTCFullYear() ? now.getUTCMonth() : 11;
  const seasons = [];
  for (let m = 0; m <= curM; m++) {
    const top = P.filter(p => Array.isArray(p.months) && p.months[m] > 0).sort((a, b) => b.months[m] - a.months[m])[0];
    if (top) seasons.push({ month: m, name: MONTHS[m], github: top.github, tokens: top.months[m], live: m === curM });
  }
  // climbers: tokens gained over the history the bot kept (first point → now)
  const climbs = P.map(p => { const h = p.hist || []; return h.length > 1 ? { github: p.github, gain: p.tokens - h[0][1], from: h[0][0] } : null; })
    .filter(x => x && x.gain > 0).sort((a, b) => b.gain - a.gain);
  const cls = {}; for (const p of P) if (p.cls) cls[p.cls] = (cls[p.cls] || 0) + 1;
  const topCls = Object.entries(cls).sort((a, b) => b[1] - a[1])[0] || null;
  return {
    year: board.year, players: P.length, tokens, prompts: sum('prompts'), activeDays: sum('days'), books: Math.round(tokens / BOOK),
    champion: P[0] || null, podium: P.slice(0, 3), harnesses, streak, days, race, seasons, climber: climbs[0] || null, cls: topCls && { name: topCls[0], players: topCls[1] },
    top1Share: tokens && P[0] ? P[0].tokens / tokens : 0,
  };
}

export function boardWrappedHTML(board, { base = '', now = new Date() } = {}) {
  const F = boardFacts(board, now), L = logos();
  const av = (login, s = 96) => `<span class="av" style="width:${s}px;height:${s}px"><img src="https://github.com/${encodeURIComponent(login)}.png?size=${s * 2}" alt="" width="${s}" height="${s}" loading="lazy" onerror="this.remove()"><i>${esc(login[0].toUpperCase())}</i></span>`;
  const name = login => `<h2 class="nm" style="--len:${Math.max(8, login.length + 1)}">@${esc(login)}</h2>`;
  const count = (n, fmt = 'big') => `<span class="cnt" data-n="${n}" data-f="${fmt}">${fmt === 'big' ? big(n) : Math.round(n).toLocaleString('en-US')}</span>`;
  const logo = h => L[h] || (h === 'antigravity' || h === 'qwen-code' ? L['gemini-cli'] : '') || '';
  const S = [];
  S.push(`<section class="s hero"><p class="k">Agent Wrapped · Leaderboard</p><h1>Wrapped<br><em>${F.year}</em></h1>
<p class="lead">${F.players} players. One board. Here's the year it had.</p><div class="stripe"><i></i><i></i><i></i><i></i><i></i><i></i></div><p class="k hint">scroll ↓</p></section>`);
  if (!F.players) return page(F, S, base);
  S.push(`<section class="s"><p class="k">Together, everyone burned</p><p class="huge">${count(F.tokens)}</p><p class="k">tokens</p>
<p class="lead">That's about ${count(F.books, 'int')} novels' worth of text, through ${count(F.prompts, 'int')} prompts over ${count(F.activeDays, 'int')} active days.</p></section>`);
  const c = F.champion;
  S.push(`<section class="s champ"><p class="k">Your #1</p><div class="crown">${av(c.github, 128)}</div>${name(c.github)}
<p class="huge sm">${count(c.tokens)}</p><p class="lead">${Math.round(F.top1Share * 100)}% of every token on the board, mostly in ${esc(NAMES[c.harness] || 'many harnesses')}.</p></section>`);
  S.push(`<section class="s"><p class="k">The podium</p><div class="pod">${[1, 0, 2].map(i => F.podium[i] ? `<div class="pd p${i + 1}" style="--d:${[1, 0, 2].indexOf(i)}">${av(F.podium[i].github, 64)}<b>@${esc(F.podium[i].github)}</b><span>${big(F.podium[i].tokens)}</span><div class="step"><em>${i + 1}</em></div></div>` : '').join('')}</div></section>`);
  if (F.race) S.push(`<section class="s"><p class="k">Closest race</p><h2>#${F.race.rank} vs #${F.race.rank + 1}</h2>
<div class="vs">${av(F.race.a.github, 72)}<span class="gap">${big(F.race.diff)}</span>${av(F.race.b.github, 72)}</div>
<p class="lead">@${esc(F.race.a.github)} leads @${esc(F.race.b.github)} by ${(F.race.gap * 100).toFixed(1)}%. One good week flips it.</p></section>`);
  S.push(`<section class="s"><p class="k">Harness of the board</p><h2>${esc(F.harnesses[0].label)}</h2>
<div class="bars">${F.harnesses.map((h, i) => `<div class="bar" style="--w:${Math.max(2, h.share * 100).toFixed(1)}%;--c:${COLOR[h.id] || '#d6ff3d'};--d:${i}"><span class="lg">${logo(h.id)}</span><b>${esc(h.label)}</b><i></i><span>${Math.round(h.share * 100)}% · ${h.players} player${h.players === 1 ? '' : 's'}</span></div>`).join('')}</div></section>`);
  if (F.seasons.length) S.push(`<section class="s"><p class="k">Seasons</p><h2>Monthly champions</h2>
<div class="sea">${F.seasons.map((x, i) => `<div class="se${x.live ? ' live' : ''}" style="--d:${i}"><span class="k">${x.name.slice(0, 3)}${x.live ? ' · live' : ''}</span>${av(x.github, 48)}<b>@${esc(x.github)}</b><span>${big(x.tokens)}</span></div>`).join('')}</div></section>`);
  if (F.climber) S.push(`<section class="s"><p class="k">Biggest climber</p>${av(F.climber.github, 96)}${name(F.climber.github)}<p class="huge sm">+${count(F.climber.gain)}</p><p class="lead">since ${esc(F.climber.from)}.</p></section>`);
  if (F.streak?.streak) S.push(`<section class="s"><p class="k">Longest streak</p><p class="huge">${count(F.streak.streak, 'int')}</p><p class="k">days in a row</p><p class="lead">@${esc(F.streak.github)} didn't take a day off.${F.days && F.days.github !== F.streak.github ? ` @${esc(F.days.github)} showed up most: ${F.days.days} days.` : ''}</p></section>`);
  if (F.cls) S.push(`<section class="s"><p class="k">The board is mostly</p><h2 class="cls">${esc(F.cls.name)}s</h2><p class="lead">${F.cls.players} of ${F.players} players got that class from their wrap.</p></section>`);
  S.push(`<section class="s end"><p class="k">Your turn</p><h2>Get on the board</h2><p class="lead">Wrap your year, then keep your spot fresh every day.</p>
<code>npx wrapped-agents --daily</code><div class="acts"><a class="btn" href="leaderboard.html">See the leaderboard</a><a class="btn alt" href="./">What's Agent Wrapped?</a></div></section>`);
  return page(F, S, base);
}

function page(F, S, base) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Leaderboard Wrapped ${F.year} · Agent Wrapped</title>
<meta name="description" content="The Agent Wrapped leaderboard's ${F.year}: ${F.players} players, ${big(F.tokens)} tokens, the champion, the closest race and the monthly seasons.">
<link rel="canonical" href="${base}leaderboard-wrapped.html"><meta property="og:title" content="Leaderboard Wrapped ${F.year}"><meta property="og:image" content="${base}og-leaderboard.png"><meta name="twitter:card" content="summary_large_image"><meta name="theme-color" content="#0b0b0b">
<style>
@font-face{font-family:'Mona Sans';src:url(fonts/mona-sans-900-normal.woff2) format('woff2');font-weight:900;font-display:swap}
@font-face{font-family:'Mona Sans';src:url(fonts/mona-sans-700-normal.woff2) format('woff2');font-weight:700;font-display:swap}
@font-face{font-family:'Commit Mono';src:url(fonts/commit-mono-700-normal.woff2) format('woff2');font-weight:700;font-display:swap}
*{box-sizing:border-box}html{scroll-snap-type:y mandatory;background:#0b0b0b}body{margin:0;color:#f3f0e8;font:18px/1.4 'Mona Sans',Inter,system-ui,sans-serif}
.s{min-height:100svh;scroll-snap-align:start;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:64px 24px;gap:14px;position:relative;overflow:hidden}
.s:nth-child(6n+1){background:radial-gradient(60% 50% at 100% 0%,#2f3bff30,transparent),radial-gradient(50% 40% at 0% 100%,#ff4fb422,transparent)}
.s:nth-child(6n+2){background:radial-gradient(70% 60% at 50% 110%,#d6ff3d1f,transparent)}
.s:nth-child(6n+3){background:radial-gradient(60% 60% at 50% 30%,#ff4fb426,transparent)}
.s:nth-child(6n+4){background:radial-gradient(60% 50% at 0% 0%,#c9b8ff22,transparent)}
.s:nth-child(6n+5){background:radial-gradient(60% 50% at 100% 100%,#ff6a1f22,transparent)}
.s:nth-child(6n){background:radial-gradient(60% 50% at 50% 0%,#35e06a1c,transparent)}
.k{font:700 13px/1 'Commit Mono',ui-monospace,monospace;letter-spacing:.16em;text-transform:uppercase;color:#8f8c84;margin:0}
h1{font:900 clamp(72px,16vw,180px)/.84 'Mona Sans',sans-serif;letter-spacing:-.05em;text-transform:uppercase;margin:8px 0}h1 em{font-style:normal;color:#d6ff3d}
h2{font:900 clamp(40px,8vw,84px)/.9 'Mona Sans',sans-serif;letter-spacing:-.045em;text-transform:uppercase;margin:4px 0;max-width:14ch;overflow-wrap:anywhere}
.huge{font:900 clamp(84px,20vw,220px)/.85 'Mona Sans',sans-serif;letter-spacing:-.055em;margin:0;color:#d6ff3d;font-variant-numeric:tabular-nums}.huge.sm{font-size:clamp(64px,13vw,140px)}
.lead{max-width:30ch;color:#cfcac0;margin:6px 0 0;font-size:clamp(18px,2.4vw,22px)}
.stripe{display:flex;width:160px;height:6px;border-radius:3px;overflow:hidden}.stripe i{flex:1}.stripe i:nth-child(1){background:#d6ff3d}.stripe i:nth-child(2){background:#ff4fb4}.stripe i:nth-child(3){background:#c9b8ff}.stripe i:nth-child(4){background:#ff6a1f}.stripe i:nth-child(5){background:#2f3bff}.stripe i:nth-child(6){background:#35e06a}
.hint{position:absolute;bottom:28px}
.av{position:relative;display:inline-grid;place-items:center;border-radius:28%;overflow:hidden;background:#1b1b1b;flex:none}.av img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.av i{font:900 28px/1 'Mona Sans';font-style:normal;color:#d6ff3d}
.crown .av{box-shadow:0 0 0 4px #d6ff3d,0 30px 80px -20px #d6ff3d66}
.pod{display:flex;align-items:flex-end;gap:14px;margin-top:20px}.pd{display:flex;flex-direction:column;align-items:center;gap:8px;width:min(28vw,180px)}
.pd b{font:700 15px/1.1 'Mona Sans';max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.pd span{font:700 13px/1 'Commit Mono',monospace;color:#8f8c84}
.step{width:100%;border-radius:16px 16px 0 0;background:#1b1b1b;box-shadow:inset 0 0 0 1px #f3f0e81f;display:grid;place-items:start center;padding-top:14px;transform-origin:bottom}
.step em{font:900 44px/1 'Mona Sans';font-style:normal;color:#8f8c84}.p1 .step{height:200px;background:#d6ff3d}.p1 .step em{color:#0b0b0b}.p2 .step{height:140px}.p3 .step{height:100px}
.vs{display:flex;align-items:center;gap:18px;margin:8px 0}.gap{font:700 16px/1 'Commit Mono',monospace;color:#ff4fb4;padding:10px 14px;border-radius:999px;box-shadow:inset 0 0 0 1px #ff4fb466}
.bars{width:min(640px,100%);display:flex;flex-direction:column;gap:12px;margin-top:14px;text-align:left}
.bar{display:grid;grid-template-columns:32px 120px 1fr auto;gap:12px;align-items:center;font-size:15px}.bar b{font-weight:700}.bar>span:last-child{min-width:132px;text-align:right;font:700 12px/1 'Commit Mono',monospace;color:#8f8c84;white-space:nowrap}
.bar i{height:14px;border-radius:7px;background:#1b1b1b;position:relative;overflow:hidden}.bar i::after{content:'';position:absolute;inset:0 auto 0 0;width:var(--w);background:var(--c);border-radius:7px;transform-origin:left}
.lg{width:32px;height:32px;border-radius:9px;background:#1b1b1b;display:grid;place-items:center}.lg svg{width:20px;height:20px}
.sea{display:flex;flex-wrap:wrap;justify-content:center;gap:12px;margin-top:14px;max-width:760px}
.se{display:flex;flex-direction:column;align-items:center;gap:8px;padding:16px;border-radius:20px;background:#141414;box-shadow:inset 0 0 0 1px #f3f0e81f;width:150px}
.se b{font:700 14px/1.1 'Mona Sans';max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.se>span:last-child{font:700 13px/1 'Commit Mono',monospace;color:#d6ff3d}.se.live{box-shadow:inset 0 0 0 2px #d6ff3d}.se.live .k{color:#d6ff3d}
.cls{color:#ff4fb4}.nm{max-width:none;white-space:nowrap;font-size:min(clamp(40px,8vw,84px),calc(150vw / var(--len)))}
code{font:700 clamp(16px,2.4vw,22px)/1 'Commit Mono',monospace;padding:18px 22px;border-radius:16px;box-shadow:inset 0 0 0 2px #8a8a8a;margin-top:10px}
.acts{display:flex;gap:10px;flex-wrap:wrap;justify-content:center;margin-top:12px}
.btn{display:inline-flex;align-items:center;padding:14px 18px;border-radius:999px;background:#d6ff3d;color:#0b0b0b;text-decoration:none;font:700 15px/1 'Mona Sans';transition:transform .16s cubic-bezier(.23,1,.32,1)}.btn:active{transform:scale(.97)}.btn.alt{background:#1b1b1b;color:#f3f0e8;box-shadow:inset 0 0 0 1px #f3f0e81f}
/* entrances: each slide plays once when it arrives */
.s>*{opacity:0;transform:translateY(26px);transition:opacity .7s cubic-bezier(.23,1,.32,1),transform .9s cubic-bezier(.23,1,.32,1)}
.s.on>*{opacity:1;transform:none}.s.on>*:nth-child(2){transition-delay:.08s}.s.on>*:nth-child(3){transition-delay:.16s}.s.on>*:nth-child(4){transition-delay:.24s}.s.on>*:nth-child(5){transition-delay:.32s}.s.on>*:nth-child(6){transition-delay:.4s}
.crown{transform:scale(.6)!important;transition:transform 1s cubic-bezier(.34,1.56,.64,1),opacity .5s!important}.s.on .crown{transform:none!important}
.pd{opacity:0;transform:translateY(40px);transition:opacity .6s,transform .8s cubic-bezier(.34,1.3,.64,1);transition-delay:calc(var(--d) * .14s + .2s)}.s.on .pd{opacity:1;transform:none}
.step{transform:scaleY(0);transition:transform .9s cubic-bezier(.23,1,.32,1);transition-delay:calc(var(--d) * .14s + .3s)}.s.on .step{transform:none}
.bar i::after{transform:scaleX(0);transition:transform 1.1s cubic-bezier(.23,1,.32,1);transition-delay:calc(var(--d) * .1s + .3s)}.s.on .bar i::after{transform:none}
.se{opacity:0;transform:scale(.9);transition:opacity .5s,transform .7s cubic-bezier(.34,1.4,.64,1);transition-delay:calc(var(--d) * .08s + .25s)}.s.on .se{opacity:1;transform:none}
.vs .gap{transform:scale(0);transition:transform .7s cubic-bezier(.34,1.56,.64,1) .45s}.s.on .vs .gap{transform:none}
@media (prefers-reduced-motion:reduce){.s>*,.pd,.step,.bar i::after,.se,.vs .gap,.crown{transition:none!important;opacity:1!important;transform:none!important}}
@media (max-width:560px){.bar{grid-template-columns:28px 1fr auto}.bar b{display:none}.pod{gap:8px}.se{width:46%}}
</style></head><body>
${S.join('\n')}
<script>
const fmt=(n,f)=>f==='int'?Math.round(n).toLocaleString('en-US'):n>=1e12?(n/1e12).toFixed(2)+'T':n>=1e9?(n/1e9).toFixed(1)+'B':n>=1e6?(n/1e6).toFixed(1)+'M':Math.round(n).toLocaleString('en-US');
const still=matchMedia('(prefers-reduced-motion: reduce)').matches;
const run=el=>{const n=+el.dataset.n,f=el.dataset.f,t0=performance.now(),D=1400;const step=t=>{const k=Math.min(1,(t-t0)/D),e=1-Math.pow(1-k,4);el.textContent=fmt(n*e,f);if(k<1)requestAnimationFrame(step)};requestAnimationFrame(step)};
const io=new IntersectionObserver(es=>es.forEach(e=>{if(!e.isIntersecting)return;e.target.classList.add('on');io.unobserve(e.target);if(!still)e.target.querySelectorAll('.cnt').forEach(run)}),{threshold:.35});
document.querySelectorAll('.s').forEach(s=>io.observe(s));
</script></body></html>`;
}
