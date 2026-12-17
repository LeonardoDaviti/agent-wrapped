// Leaderboard Wrapped (site/leaderboard-wrapped.html): the board's own year in review, built from leaderboard/players.json.
// Static HTML, full-height slides that snap; each slide plays once when it scrolls in (no idle loops).
import { logos } from './render.mjs';

import { esc, big, av, count, name, slidesPage } from './slides.mjs';
import { season, seasonMonth, PIX, pix } from './leaderboard-page.mjs';
import { shareSlide, avatar } from './slides.mjs';
import { NAMES, logoOf } from './common.mjs';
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
  // same season rules as the board page; the last month is live only while that year is still running
  const curM = seasonMonth(board, now), running = board.year === now.getUTCFullYear();
  const seasons = [];
  for (let m = 0; m <= curM; m++) {
    const top = season(P, board.year, m)[0];
    if (top) seasons.push({ month: m, name: MONTHS[m], github: top.github, tokens: top.tokens, live: running && m === curM });
  }
  // climbers: tokens gained over the history the bot kept (first point → now)
  const climbs = P.map(p => { const h = p.hist || []; return h.length > 1 ? { github: p.github, gain: p.tokens - h[0][1], from: h[0][0] } : null; })
    .filter(x => x && x.gain > 0).sort((a, b) => b.gain - a.gain);
  const cls = {}; for (const p of P) if (p.cls) cls[p.cls] = (cls[p.cls] || 0) + 1;
  const topCls = Object.entries(cls).sort((a, b) => b[1] - a[1])[0] || null;
  return {
    year: board.year, players: P.length, tokens, prompts: sum('prompts'), activeDays: sum('days'), books: Math.round(tokens / BOOK),
    champion: P[0] || null, podium: P.slice(0, 3), harnesses, streak, days, race, seasons, climber: climbs[0] || null, cls: topCls && { name: topCls[0], players: topCls[1] },
    top1Share: tokens && P[0] ? P[0].tokens / tokens : 0, top: P.slice(0, 8), running: board.year === now.getUTCFullYear(),
  };
}

export function boardWrappedHTML(board, { base = '', now = new Date() } = {}) {
  const F = boardFacts(board, now), L = logos();
  const logo = h => logoOf(L, h);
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
  S.push(boardShare(F, now, base));
  S.push(`<section class="s end"><p class="k">Your turn</p><h2>Get on the board</h2><p class="lead">Wrap your year, then keep your spot fresh every day.</p>
<code>npx wrapped-agents --daily</code><div class="acts"><a class="btn" href="leaderboard.html">See the leaderboard</a><a class="btn alt" href="./">What's Agent Wrapped?</a></div></section>`);
  return page(F, S, base);
}

function page(F, S, base) {
  return slidesPage({ title: `Leaderboard Wrapped ${F.year} · Agent Wrapped`, canonical: `${base}leaderboard-wrapped.html`, image: `${base}og-leaderboard.png`, sections: S,
    description: `The Agent Wrapped leaderboard's ${F.year}: ${F.players} players, ${big(F.tokens)} tokens, the champion, the closest race and the monthly seasons.` });
}

// ---- share card: a "final standings" poster — a sports results sheet, not a story slide
function boardShare(F, now, base) {
  const max = F.top[0]?.tokens || 1;
  const when = F.running ? `Standings · ${now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}` : 'Final standings';
  const rows = F.top.map((p, i) => `<li class="${i < 3 ? 'pod' : ''}" data-login="${esc(p.github.toLowerCase())}" data-rank="${i + 1}" data-tokens="${big(p.tokens)}"><span class="rk">${String(i + 1).padStart(2, '0')}</span>${avatar(p.github)}<span class="who"><b>@${esc(p.github)}</b><small>${esc(NAMES[p.harness] || '')}</small></span><span class="tk">${big(p.tokens)}</span><i style="--s:${(p.tokens / max * 100).toFixed(1)}%"></i></li>`).join('');
  const card = `<div class="lb-grid"><div class="lb-l"><div class="lb-top"><span>Agent Wrapped</span><span>${when}</span></div>
<div class="lb-yr">${F.year}</div><div class="lb-t">Leader<br>board</div>
<div class="lb-q">Who burned the most tokens with AI coding agents?</div>
<div class="lb-tro">${pix(PIX.trophy, '#d6ff3d', 14)}</div></div>
<div class="lb-r"><ol>${rows}</ol>
<div class="lb-foot"><span><b>${big(F.tokens)}</b>tokens</span><span><b>${F.players}</b>players</span><span><b>${esc(F.harnesses[0]?.label || '')}</b>top harness</span></div>
<div class="lb-url">leonardodaviti.github.io/agent-wrapped · npx wrapped-agents</div></div></div>`;
  const caption = `The Agent Wrapped leaderboard ${F.year} 🏆 ${F.players} players burned ${big(F.tokens)} tokens with AI coding agents. Who's on top:`;
  const mine = `#{rank} on the Agent Wrapped leaderboard ${F.year} 🏆 {tokens} tokens with AI coding agents. ${F.players} players, ${big(F.tokens)} tokens together.`;
  return shareSlide({ kind: 'lb', title: 'Share the standings', card, cardCss: LB_CSS, caption, mine, url: `${base}leaderboard-wrapped.html`, file: `leaderboard-${F.year}` });
}
const LB_CSS = `
.card,.card *{box-sizing:border-box}.card{text-align:left;line-height:1.2;font-size:16px}
.card.lb{background:#0b0b0b;color:#f3f0e8;font-family:'Mona Sans',sans-serif;position:relative;overflow:hidden}
.card.lb::before{content:'';position:absolute;inset:0;background:radial-gradient(60% 40% at 100% 0%,#2f3bff40,transparent),radial-gradient(50% 35% at 0% 100%,#ff4fb430,transparent)}
.card.lb .lb-grid{position:relative;height:100%;display:flex;flex-direction:column;padding:84px 80px 72px;gap:40px}
.card.lb .lb-top{display:flex;justify-content:space-between;font:700 26px/1 'Commit Mono',monospace;letter-spacing:.16em;text-transform:uppercase;color:#8f8c84}
.card.lb .lb-yr{font:900 300px/.8 'Mona Sans';letter-spacing:-.06em;color:transparent;-webkit-text-stroke:4px #d6ff3d;margin-top:40px}
.card.lb .lb-t{font:900 150px/.84 'Mona Sans';letter-spacing:-.05em;text-transform:uppercase}
.card.lb .lb-q{font:700 34px/1.25 'Mona Sans';color:#cfcac0;max-width:640px}
.card.lb .lb-tro{position:absolute;right:70px;top:230px;opacity:.9}
.card.lb .lb-l{position:relative;display:flex;flex-direction:column;gap:22px}
.card.lb .lb-r{display:flex;flex-direction:column;gap:30px;flex:1;justify-content:flex-end}
.card.lb ol{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:14px}
.card.lb li{position:relative;display:grid;grid-template-columns:86px 72px 1fr auto;gap:22px;align-items:center;padding:18px 26px;border-radius:22px;background:#161616;overflow:hidden}
.card.lb li i{position:absolute;left:0;bottom:0;height:5px;width:var(--s);background:#f3f0e833}
.card.lb li.pod i{background:#d6ff3d}
.card.lb .rk{font:900 52px/1 'Mona Sans';letter-spacing:-.04em;color:#8f8c84}.card.lb li.pod .rk{color:#d6ff3d}
.card.lb .ava{width:72px;height:72px;border-radius:20px;object-fit:cover;background:#222}
.card.lb .who{display:flex;flex-direction:column;gap:6px;min-width:0}.card.lb .who b{font:900 38px/1 'Mona Sans';letter-spacing:-.03em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.card.lb .who small{font:700 20px/1 'Commit Mono',monospace;color:#8f8c84;text-transform:uppercase;letter-spacing:.08em}
.card.lb .tk{font:900 50px/1 'Mona Sans';letter-spacing:-.04em}
.card.lb li.me{background:#d6ff3d;color:#0b0b0b}.card.lb li.me .rk,.card.lb li.me .who small{color:#0b0b0b}.card.lb li.me i{background:#0b0b0b55}
.card.lb .lb-foot{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}
.card.lb .lb-foot span{display:flex;flex-direction:column;gap:8px;padding:22px 24px;border-radius:22px;box-shadow:inset 0 0 0 2px #f3f0e826;font:700 20px/1 'Commit Mono',monospace;letter-spacing:.12em;text-transform:uppercase;color:#8f8c84}
.card.lb .lb-foot b{font:900 46px/1 'Mona Sans';letter-spacing:-.03em;color:#f3f0e8;text-transform:none}
.card.lb .lb-url{font:700 22px/1 'Commit Mono',monospace;color:#8f8c84;text-align:center}
/* sizes */
.card.lb .lb-foot b{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.card.lb.f-story .lb-yr{font-size:250px;margin-top:20px}.card.lb.f-story .lb-t{font-size:130px}.card.lb.f-story li{padding:14px 24px}.card.lb.f-story .lb-tro{top:150px}
.card.lb.f-portrait .lb-grid{padding:64px 64px 52px;gap:26px}.card.lb.f-portrait .lb-yr{display:none}.card.lb.f-portrait .lb-t{font-size:112px}.card.lb.f-portrait .lb-tro{top:70px;transform:scale(.8);transform-origin:top right}
.card.lb.f-portrait .lb-q{font-size:30px}.card.lb.f-portrait li{padding:12px 22px}.card.lb.f-portrait .lb-r{gap:20px}.card.lb.f-portrait .lb-foot b{font-size:38px}.card.lb.f-portrait .lb-foot span{padding:16px 20px;font-size:17px}
.card.lb.f-portrait li:nth-child(n+6),.card.lb.f-square li:nth-child(n+5),.card.lb.f-wide li:nth-child(n+6){display:none}
.card.lb.f-square .lb-grid{padding:56px 60px 48px;gap:22px}.card.lb.f-square .lb-yr,.card.lb.f-square .lb-q,.card.lb.f-square .lb-url{display:none}.card.lb.f-square .lb-t{font-size:92px}
.card.lb.f-square .lb-tro{top:40px;transform:scale(.62);transform-origin:top right}.card.lb.f-square li{padding:10px 22px}.card.lb.f-square .lb-r{gap:18px}
.card.lb.f-square .lb-foot b{font-size:34px}.card.lb.f-square .lb-foot span{padding:14px 18px;font-size:16px}
.card.lb.f-wide .lb-grid{flex-direction:row;padding:56px 64px;gap:56px}.card.lb.f-wide .lb-l{width:540px;flex:none}.card.lb.f-wide .lb-yr{font-size:180px;margin-top:20px}
.card.lb.f-wide .lb-t{font-size:100px}.card.lb.f-wide .lb-q{font-size:28px}.card.lb.f-wide .lb-tro{display:none}
.card.lb.f-wide .lb-top{font-size:20px;flex-direction:column;gap:12px}.card.lb.f-wide li{padding:8px 22px;grid-template-columns:70px 56px 1fr auto}.card.lb.f-wide .ava{width:56px;height:56px;border-radius:16px}
.card.lb.f-wide .who b{font-size:30px}.card.lb.f-wide .who small{font-size:16px}.card.lb.f-wide .tk{font-size:40px}.card.lb.f-wide .rk{font-size:40px}.card.lb.f-wide ol{gap:10px}.card.lb.f-wide .lb-r{gap:16px;justify-content:center}
.card.lb.f-wide .lb-foot b{font-size:32px}.card.lb.f-wide .lb-foot span{padding:12px 18px;font-size:15px}.card.lb.f-wide .lb-url{font-size:18px}
`;
