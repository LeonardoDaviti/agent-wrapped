// The public leaderboard page (site/leaderboard.html), built from leaderboard/players.json at deploy time: static HTML, no fetch.
// Our look (the landing's faces and HUD), one scrolling list; every row wears its player's main harness theme. Trophies = tokens.
import fs from 'node:fs';
import path from 'node:path';
import { logos } from './render.mjs';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const big = n => n >= 1e12 ? (n / 1e12).toFixed(2) + 'T' : n >= 1e9 ? (n / 1e9).toFixed(1) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : Math.round(n).toLocaleString('en-US');
const NAMES = { 'claude-code': 'Claude Code', codex: 'Codex', cursor: 'Cursor', 'gemini-cli': 'Gemini CLI', 'qwen-code': 'Qwen Code', opencode: 'OpenCode', pi: 'Pi', openclaw: 'OpenClaw', antigravity: 'Antigravity', 'mistral-vibe': 'Mistral Vibe' };
// row themes = the landing's harness palettes (site/index.html), so a row reads as "that harness" at a glance
const THEME = `
.r{--bg:#0b0b0b;--fg:#f3f0e8;--dim:#8f8c84;--acc:#d6ff3d;--sf:#1b1b1b;--line:#f3f0e81f;--fd:'Mona Sans',Inter,system-ui,sans-serif;--fwt:900;--fs:normal;--fl:-.045em;--tt:none}
.r.claude-code{--bg:#141413;--acc:#d77757;--sf:#232220;--fd:'Commit Mono',ui-monospace,monospace;--fwt:700;--fl:-.04em}
.r.codex{--bg:radial-gradient(80% 140% at 10% 0%,#dbdffe,transparent),radial-gradient(70% 160% at 95% 80%,#a4cdfb,transparent),#eef0ff;--fg:#0b0b0b;--dim:#474b66;--acc:#3b5bfd;--sf:#ffffffb3;--line:#0b0b0b1f;--fd:'Mona Sans',system-ui,sans-serif;--fl:-.04em}
.r.pi{--bg:linear-gradient(#ffffff08 1px,transparent 1px) 0 0/22px 22px,linear-gradient(90deg,#ffffff08 1px,transparent 1px) 0 0/22px 22px,#0d1116;--fg:#ebe7e4;--dim:#9fa4ab;--acc:#6a9fcc;--sf:#18202b;--fd:'Source Serif 4',Georgia,serif;--fwt:600;--fs:italic;--fl:-.02em}
.r.mistral-vibe{--bg:linear-gradient(90deg,#ffaf01 0 20%,#ff8204 0 40%,#fa500f 0 60%,#e51300 0 80%,#c4001d 0) top/100% 5px no-repeat,#1d1d2a;--fg:#f5f4ef;--dim:#a9a8b8;--acc:#ff8204;--sf:#2c2c3c;--fd:'Mona Sans',system-ui,sans-serif;--fwt:900;--tt:uppercase;--fl:-.03em}
.r.openclaw{--bg:radial-gradient(70% 140% at 90% 0%,#ff4d4d2e,transparent),#050810;--fg:#f5fbff;--dim:#9aa3b5;--acc:#ff4d4d;--sf:#121826;--fd:'Mona Sans',system-ui,sans-serif;--fwt:900}
.r.opencode{--bg:#0a0a0a;--fg:#eee;--dim:#8a8a8a;--acc:#fab283;--sf:#1e1e1e}
.r.cursor{--bg:radial-gradient(70% 120% at 85% 20%,#ffffff12,transparent),#0a0a0a;--fg:#ededed;--dim:#8f8f8f;--acc:#ededed;--sf:#1c1c1c;--fd:'Mona Sans',system-ui,sans-serif}
.r.gemini-cli,.r.qwen-code,.r.antigravity{--bg:radial-gradient(60% 140% at 8% 0%,#4285f43a,transparent),radial-gradient(50% 140% at 96% 40%,#9b72cb36,transparent),#131314;--fg:#e3e3e3;--dim:#9aa0a6;--acc:#8ab4f8;--sf:#1e1f20;--fd:'Mona Sans',system-ui,sans-serif}`;

// background: hand-drawn pixel sprites in the empty side margins (one SVG path each, brand colours, one fade-in; no script)
const PIX = {
  bot: `.....#.....
.....#.....
...#####...
.#########.
.##..#..##.
.##..#..##.
.#########.
.###...###.
..#######..
....###....
..#######..
.##.###.##.
.##.###.##.
....#.#....
...##.##...`,
  trophy: `.###########.
#.#########.#
#.####.####.#
#.###..####.#
.#.###.###.#.
..#.##.##.#..
...#######...
.....###.....
.....###.....
....#####....
...#######...
...#######...`,
  term: `######################
#.#.#.################
######################
#....................#
#.#..................#
#..#..#####..###.....#
#.#..................#
#....................#
#..#######...........#
#....................#
#.####...............#
######################`,
  coins: `..#####.....#####..
.#######...#######.
##.....##.##.....##
####.#########.####
####.#########.####
.###.###...###.###.
..#####.....#####..
.......#####.......
......#######......
.....##.....##.....
.....####.####.....
.....####.####.....
......###.###......
.......#####.......`,
  rocket: `....#....
...###...
..#####..
..##.##..
..#####..
..#####..
..#####..
.#######.
##.###.##
#..#.#..#
...#.#...
....#....`,
  heart: `.##...##.
####.####
#########
#########
.#######.
..#####..
...###...
....#....`,
  swarm: `.###...###...###.
#.#.#.#.#.#.#.#.#
#####.#####.#####
.#.#...#.#...#.#.`,
  limit: `########################
##########.............#
##########.............#
########################`,
};
/** a pixel grid → crisp SVG, one path (each row's runs as rectangles) */
const pix = (g, c, s) => {
  const rows = g.split('\n'), w = Math.max(...rows.map(r => r.length)), h = rows.length;
  let d = '';
  rows.forEach((r, y) => r.replace(/#+/g, (m, x) => { d += `M${x} ${y}h${m.length}v1h-${m.length}z`; return m; }));
  return `<svg viewBox="0 0 ${w} ${h}" width="${w * s}" height="${h * s}" shape-rendering="crispEdges"><path fill="${c}" d="${d}"/></svg>`;
};
const SPRITES = [
  ['l', 7, 5, '#d6ff3d', 'bot', 7], ['r', 7, 9, '#ff4fb4', 'trophy', 7],
  ['l', 3, 38, '#7d86ff', 'term', 6], ['r', 5, 40, '#35e06a', 'coins', 6],
  ['l', 8, 68, '#ff6a1f', 'rocket', 7], ['r', 8, 72, '#c9b8ff', 'heart', 8],
  ['l', 3, 90, '#c9b8ff', 'swarm', 6, 'w'], ['r', 3, 91, '#d6ff3d', 'limit', 5, 'w'],
];
const ART = `<div class="art" aria-hidden="true">${SPRITES.map(([side, x, y, c, k, sz, cls], i) =>
  `<i class="${cls || ''}" style="${side === 'l' ? 'left' : 'right'}:${x}vw;top:${y}vh;--d:${i}">${pix(PIX[k], c, sz)}</i>`).join('')}</div>`;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const TROPHY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h10v3h3a1 1 0 0 1 1 1v1a5 5 0 0 1-4.3 4.95A5 5 0 0 1 13 16.9V19h3v2H8v-2h3v-2.1a5 5 0 0 1-3.7-3.95A5 5 0 0 1 3 8V7a1 1 0 0 1 1-1h3zM5 8a3 3 0 0 0 2 2.83V8zm14 0h-2v2.83A3 3 0 0 0 19 8"/></svg>';
const ARROW_UP = '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M5 1.5 9 7.5H1z"/></svg>';
/** a monthly season: players with tokens that month, ranked by them */
export function season(players, year, mi) {
  return players.filter(p => p.year === year && Array.isArray(p.months) && p.months[mi] > 0)
    .map(p => ({ ...p, tokens: p.months[mi], move: null, season: true }))
    .sort((a, b) => b.tokens - a.tokens || a.github.localeCompare(b.github));
}
/** the board's season for a build date: this month if the board is this year's, else its last month (December) */
export const seasonMonth = (board, now = new Date()) => board.year === now.getUTCFullYear() ? now.getUTCMonth() : 11;

// the og card shows the top 4; open places become "@you?" rows so a small board still invites people in
const PH = ['codex', 'cursor', 'openclaw', 'gemini-cli'];
const ogRows = players => [...players.slice(0, 4), ...PH.slice(0, Math.max(0, 4 - players.length)).map(h => ({ ph: 1, github: '@you?', harness: h }))];

export function leaderboardHTML(board, { base = '', og = false, ogVersion = '', now = new Date() } = {}) {
  const L = logos(), players = board.players || [];
  const mi = seasonMonth(board, now), sp = season(players, board.year, mi);
  // past champions this year: the #1 of every finished month that has data
  const champs = Array.from({ length: mi }, (_, m) => [m, season(players, board.year, m)[0]]).filter(([, p]) => p).reverse(); // latest first
  const daysLeft = Math.max(0, Math.ceil((Date.UTC(board.year, mi + 1, 1) - now.getTime()) / 864e5));
  // movement since a player's previous update: tokens gained and places climbed (nothing when they didn't move)
  const moveOf = p => {
    // only fresh movement: a player who stopped syncing doesn't keep an old arrow (2 days covers a skipped sync)
    const m = p.move; if (!m || !(m.tokens > 0) || !p.updated || now - Date.parse(p.updated) > 2 * 864e5) return '';
    return `<small class="mv">${ARROW_UP}${big(m.tokens)}${m.rank > 0 ? `<b>↑${m.rank}</b>` : ''}</small>`;
  };
  const row = (p, i) => {
    if (p.ph) return `<div class="r ph ${p.harness}"><span class="n">${i + 1}</span><span class="av"><i>?</i></span><span class="who"><b>${esc(p.github)}</b><small>wrap yours · npx wrapped-agents</small></span><span class="lg">${L[p.harness] || ''}</span><span class="tr">🏆 ?</span></div>`;
    const h = NAMES[p.harness] ? p.harness : 'wrapped', logo = L[h] || (h === 'antigravity' || h === 'qwen-code' ? L['gemini-cli'] : '') || '';
    return `<a class="r ${h}${i < 3 ? ' top' : ''}"${p.season ? '' : ` id="${esc(p.github.toLowerCase())}"`} href="w.html#d=${esc(p.wrap)}" style="--i:${Math.min(i, 20)}">
  <span class="n">${i + 1}</span>
  <span class="av"><img src="https://github.com/${encodeURIComponent(p.github)}.png?size=96" alt="" loading="lazy" width="48" height="48" onerror="this.remove()"><i>${esc(p.github[0].toUpperCase())}</i></span>
  <span class="who"><b>@${esc(p.github)}</b><small>${esc(p.cls || '')}${p.cls ? ' · ' : ''}${esc(NAMES[h])}</small></span>
  <span class="lg" title="${esc(NAMES[h])}">${logo}</span>
  <span class="tc"><span class="tr">${TROPHY}${big(p.tokens)}</span>${moveOf(p)}</span>
</a>`;
  };
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Leaderboard ${board.year} · Agent Wrapped</title>
<meta name="description" content="The Agent Wrapped leaderboard: who burned the most tokens with AI coding agents in ${board.year}. Trophies = tokens.">
<link rel="canonical" href="${base}leaderboard.html"><meta property="og:image" content="${base}og-leaderboard.png${ogVersion ? '?v=' + ogVersion : ''}"><meta property="og:title" content="Leaderboard ${board.year} · Agent Wrapped"><meta property="og:description" content="Who burned the most tokens with AI agents this year? Trophies = tokens."><meta name="twitter:card" content="summary_large_image"><meta name="theme-color" content="#0b0b0b"><link rel="icon" href="icon.png">
<style>
@font-face{font-family:'Mona Sans';src:url(fonts/mona-sans-900-normal.woff2) format('woff2');font-weight:900;font-display:swap}
@font-face{font-family:'Mona Sans';src:url(fonts/mona-sans-700-normal.woff2) format('woff2');font-weight:700;font-display:swap}
@font-face{font-family:'Commit Mono';src:url(fonts/commit-mono-400-normal.woff2) format('woff2');font-weight:400;font-display:swap}
@font-face{font-family:'Commit Mono';src:url(fonts/commit-mono-700-normal.woff2) format('woff2');font-weight:700;font-display:swap}
@font-face{font-family:'Source Serif 4';src:url(fonts/source-serif-4-600-italic.woff2) format('woff2');font-weight:600;font-style:italic;font-display:swap}
*{box-sizing:border-box}html,body{margin:0}body{min-height:100vh}
body{background:radial-gradient(50% 36% at 100% 0%,#2f3bff24,transparent),radial-gradient(40% 30% at 0% 0%,#ff4fb41a,transparent),#0b0b0b;background-attachment:fixed;color:#f3f0e8;font:16px/1.4 'Mona Sans',Inter,system-ui,sans-serif;display:flex;flex-direction:column}
.hud{font:700 12px/1 'Commit Mono',ui-monospace,monospace;letter-spacing:.14em;text-transform:uppercase}
header{flex:none;width:100%;max-width:760px;margin:0 auto;padding:28px 20px 18px}
header nav{display:flex;justify-content:space-between;align-items:center}header a{color:inherit;text-decoration:none}
header nav a.hud{display:inline-flex;gap:10px;align-items:center}header nav svg{width:16px;height:16px}header nav .brand img{border-radius:6px;display:block}
h1{font:900 clamp(44px,9vw,84px)/.86 'Mona Sans',Inter,sans-serif;letter-spacing:-.045em;text-transform:uppercase;margin:34px 0 14px}h1 em{font-style:normal;color:#d6ff3d}
.stripe{display:flex;height:6px;width:132px;border-radius:3px;overflow:hidden;margin:0 0 16px}.stripe i{flex:1}
.sub{display:flex;gap:16px;flex-wrap:wrap;align-items:center;color:#8f8c84}
.join{margin-left:auto;display:inline-flex;align-items:center;gap:10px;background:#d6ff3d;color:#0b0b0b;border:0;border-radius:999px;padding:11px 14px;font:700 14px/1 'Mona Sans',sans-serif;cursor:pointer;transition:transform .16s cubic-bezier(.23,1,.32,1)}
.join:active{transform:scale(.97)}.join svg{width:15px;height:15px}.join.alt{background:#1b1b1b;color:#f3f0e8;box-shadow:inset 0 0 0 1px #f3f0e81f}.acts{margin-left:auto;display:inline-flex;gap:8px}.acts .join{margin-left:0}
main{flex:1}html{scroll-padding-top:24px}
.art{position:fixed;inset:0;z-index:-1;pointer-events:none;overflow:hidden}
.art i{position:absolute;display:block;opacity:.34;animation:art .9s cubic-bezier(.23,1,.32,1) both;animation-delay:calc(var(--d) * 90ms + 200ms)}
@keyframes art{from{opacity:0;transform:translateY(8px)}}
@media (max-width:1240px){.art i{opacity:.18}.art .w{display:none}}@media (max-width:820px){.art{display:none}}
body.og .art{display:none}
.list{max-width:760px;margin:0 auto;padding:12px 20px 40px;display:flex;flex-direction:column;gap:10px}
${THEME}
.r{position:relative;display:grid;grid-template-columns:52px 48px 1fr auto auto;gap:14px;align-items:center;padding:14px 18px;border-radius:18px;background:var(--bg);color:var(--fg);text-decoration:none;box-shadow:inset 0 0 0 1px var(--line);
  animation:in .5s cubic-bezier(.23,1,.32,1) both;animation-delay:calc(var(--i) * 30ms);transition:transform .2s cubic-bezier(.23,1,.32,1)}
@keyframes in{from{opacity:0;transform:translateY(12px)}}
@media (hover:hover) and (pointer:fine){.r:hover{transform:translateY(-2px)}}
.r:active{transform:scale(.99)}
.n{font:var(--fwt) 30px/1 var(--fd);font-style:var(--fs);letter-spacing:var(--fl);color:var(--dim);text-align:center;font-variant-numeric:tabular-nums}
.top .n{color:var(--acc);font-size:38px}
.av{position:relative;width:48px;height:48px;border-radius:14px;background:var(--sf);overflow:hidden;display:grid;place-items:center}.av img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.av i{font:var(--fwt) 22px/1 var(--fd);font-style:normal;color:var(--acc)}
.top .av{box-shadow:0 0 0 2px var(--acc)}
.who{min-width:0;display:flex;flex-direction:column;gap:4px}
.who b{font:var(--fwt) 21px/1.1 var(--fd);font-style:var(--fs);letter-spacing:var(--fl);text-transform:var(--tt);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.who small{font:400 12px/1.2 'Commit Mono',monospace;color:var(--dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.lg{width:34px;height:34px;border-radius:10px;background:var(--sf);display:grid;place-items:center}.lg svg{width:22px;height:22px}
.tr{display:inline-flex;align-items:center;gap:8px;font:var(--fwt) 24px/1 var(--fd);font-style:var(--fs);letter-spacing:var(--fl);font-variant-numeric:tabular-nums;min-width:110px;justify-content:flex-end}
.tr svg{width:20px;height:20px;fill:var(--acc);flex:none}
.r:target{box-shadow:inset 0 0 0 2px var(--acc),0 0 0 4px #f3f0e822}
.tabs{max-width:760px;margin:0 auto;padding:4px 20px 6px;display:flex;gap:6px;align-items:center}
.tabs button,.tabs a{font:inherit;letter-spacing:inherit;text-transform:inherit;color:#8f8c84;background:transparent;border:0;border-radius:999px;padding:10px 14px;cursor:pointer;text-decoration:none;transition:color .2s,background-color .2s,transform .16s cubic-bezier(.23,1,.32,1)}
.tabs button:active,.tabs a:active{transform:scale(.97)}
.tabs [aria-selected=true]{background:#f3f0e8;color:#0b0b0b}.tabs a{margin-left:auto;box-shadow:inset 0 0 0 1px #f3f0e81f;color:#f3f0e8}
@media (hover:hover) and (pointer:fine){.tabs button:hover:not([aria-selected=true]){color:#f3f0e8}.tabs a:hover{background:#1b1b1b}}
.list[hidden]{display:none}
.shead{display:flex;align-items:baseline;justify-content:space-between;gap:12px;padding:6px 4px 2px}.shead b{font:900 34px/1 'Mona Sans',sans-serif;letter-spacing:-.045em;text-transform:uppercase}.shead .hud{color:#8f8c84}
.champs{display:flex;gap:8px;overflow-x:auto;padding:2px 0 6px;scrollbar-width:none}
.ch{flex:none;display:inline-flex;align-items:center;gap:8px;padding:8px 12px 8px 10px;border-radius:999px;background:#1b1b1b;box-shadow:inset 0 0 0 1px #f3f0e81f;color:#f3f0e8;text-decoration:none;font:700 13px/1 'Mona Sans',sans-serif}
.ch img{border-radius:50%}.ch .hud{color:#d6ff3d}.ch span:last-child{color:#8f8c84;font-variant-numeric:tabular-nums}
.tc{display:flex;flex-direction:column;align-items:flex-end;gap:5px}
.mv{display:inline-flex;align-items:center;gap:4px;font:700 12px/1 'Commit Mono',ui-monospace,monospace;color:var(--acc);font-variant-numeric:tabular-nums;animation:mv .6s cubic-bezier(.23,1,.32,1) both;animation-delay:calc(var(--i) * 30ms + 250ms)}
.mv svg{width:9px;height:9px;fill:currentColor}.mv b{margin-left:4px;padding:2px 5px;border-radius:6px;background:var(--acc);color:var(--bg);font-weight:700}
.r.codex .mv b,.r.mistral-vibe .mv b,.r.pi .mv b,.r.openclaw .mv b,.r.gemini-cli .mv b,.r.qwen-code .mv b,.r.antigravity .mv b{color:#0b0b0b}
@keyframes mv{from{opacity:0;transform:translateY(4px)}}
.empty{text-align:center;color:#8f8c84;padding:60px 0}
footer{flex:none;text-align:center;padding:14px;color:#8f8c84}footer a{color:inherit}
@media (max-width:560px){.sub .acts{margin-left:0;width:100%}.acts .join{flex:1;justify-content:center}.r{grid-template-columns:30px 40px 1fr auto auto;gap:10px;padding:12px 12px}.lg{width:28px;height:28px;border-radius:8px}.lg svg{width:18px;height:18px}.who small{display:none}.sub .join{margin-left:0}.av{width:40px;height:40px}.n{font-size:22px}.top .n{font-size:28px}.who b{font-size:17px}.tr{font-size:19px;min-width:0}}
@media (prefers-reduced-motion:reduce){.r,.art i,.mv{animation:none;transition:none}}
${og ? `body.og{width:1200px;height:630px;overflow:hidden;display:grid;grid-template-columns:520px 1fr;gap:40px;padding:56px 60px;box-sizing:border-box;background:radial-gradient(55% 70% at 100% 0%,#2f3bff2e,transparent),radial-gradient(45% 60% at 0% 100%,#ff4fb41f,transparent),#0b0b0b}
body.og header{padding:0;max-width:none;display:flex;flex-direction:column;min-width:0}body.og h1{font-size:68px;margin:44px 0 18px}
body.og .sub{font-size:15px}body.og .acts,body.og footer,body.og nav a:last-child{display:none}
body.og .ogcmd{margin-top:auto;font:400 20px/1 'Commit Mono',monospace;color:#f3f0e8;border:2px solid #8a8a8a;border-radius:14px;padding:16px 20px}
body.og main{overflow:visible;-webkit-mask:none}body.og .list{padding:0;max-width:none;justify-content:center;height:100%}
body.og .r{animation:none;padding:12px 18px}body.og .ph{background:transparent!important;box-shadow:inset 0 0 0 2px #f3f0e833;opacity:.75}
body.og .ph .who b{color:#f3f0e8}` : ''}
.ph .av i{font-style:normal}
</style></head><body${og ? ' class="og"' : ''}>
<header><nav><a class="hud brand" href="./"><img src="icon.png" alt="" width="22" height="22">Agent Wrapped</a><a class="hud" href="https://github.com/LeonardoDaviti/agent-wrapped"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 .5C5.65.5.5 5.65.5 12a11.5 11.5 0 0 0 7.86 10.92c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.41-2.69 5.39-5.25 5.67.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5z"/></svg>GitHub</a></nav>
<h1>Leaderboard <em>${board.year}</em></h1><div class="stripe" aria-hidden="true"><i style="background:#d6ff3d"></i><i style="background:#ff4fb4"></i><i style="background:#c9b8ff"></i><i style="background:#ff6a1f"></i><i style="background:#2f3bff"></i><i style="background:#35e06a"></i></div>
<div class="sub hud"><span>${og ? "Who burned the most tokens? · " : ""}${players.length} player${players.length === 1 ? '' : 's'}</span><span>trophies = tokens</span><span class="acts"><button class="join alt" id="share"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg>Share</button><button class="join" id="join">Get on the board</button></span></div>${og ? '<div class="ogcmd">› wrap my ' + board.year + ' with npx wrapped-agents</div>' : ''}</header>
${og ? '' : ART}<main>${og ? '' : `<div class="tabs hud" role="tablist"><button role="tab" aria-selected="true" data-v="year">${board.year}</button><button role="tab" aria-selected="false" data-v="season">${MONTHS[mi]} season</button><a href="leaderboard-wrapped.html">Wrapped</a></div>`}
<div class="list" data-view="year">${(og ? ogRows(players) : players).length ? (og ? ogRows(players) : players).map(row).join('') : '<div class="empty hud">No one yet. Be the first.</div>'}</div>
${og ? '' : `<div class="list" data-view="season" hidden><div class="shead"><b>${MONTHS[mi]}</b><span class="hud">${daysLeft ? `${daysLeft} day${daysLeft === 1 ? '' : 's'} left` : 'final'} · tokens this month</span></div>
${champs.length ? `<div class="champs">${champs.map(([m, p]) => `<a class="ch" href="#${esc(p.github.toLowerCase())}"><span class="hud">${MONTHS[m].slice(0, 3)}</span><img src="https://github.com/${encodeURIComponent(p.github)}.png?size=48" alt="" width="22" height="22" loading="lazy" onerror="this.remove()"><b>@${esc(p.github)}</b><span>${big(p.tokens)}</span></a>`).join('')}</div>` : ''}
${sp.length ? sp.map(row).join('') : `<div class="empty hud">The ${MONTHS[mi]} season is open. Update your wrap to enter.</div>`}</div>`}</main>
<footer class="hud">Open your wrap · last slide · Join the leaderboard</footer>
<script>
const j=document.getElementById('join'),t='wrap my ${board.year} with npx wrapped-agents and add me on the leaderboard';
j.onclick=async()=>{try{await navigator.clipboard.writeText(t);j.textContent='Copied: paste it into your agent'}catch{j.textContent=t}};
const tabs=[...document.querySelectorAll('.tabs button')],lists=[...document.querySelectorAll('.list[data-view]')];
const show=v=>{tabs.forEach(b=>b.setAttribute('aria-selected',b.dataset.v===v));lists.forEach(l=>{l.hidden=l.dataset.view!==v;if(!l.hidden)[...l.querySelectorAll('.r,.mv')].forEach(x=>{x.style.animation='none';x.offsetWidth;x.style.animation=''})})};
tabs.forEach(b=>b.onclick=()=>{show(b.dataset.v);history.replaceState(null,'',b.dataset.v==='season'?'#season':location.pathname)});
if(location.hash==='#season')show('season');
document.querySelectorAll('.ch').forEach(a=>a.addEventListener('click',()=>show('year')));
const h=location.hash.slice(1).toLowerCase(),el=h&&document.getElementById(h);if(el)el.scrollIntoView({block:'center'});
const sb=document.getElementById('share');
sb.onclick=async()=>{const me=el&&el.querySelector('.who b'),rank=el&&el.querySelector('.n'),url=location.href.split('?')[0];
 const text=me?me.textContent+' is #'+rank.textContent+' on the Agent Wrapped leaderboard 🏆 Trophies = tokens.':'Who burned the most tokens with AI agents this year? 🏆 The Agent Wrapped leaderboard.';
 try{if(navigator.share){await navigator.share({title:'Agent Wrapped leaderboard',text,url});return}}catch(e){if(e&&e.name==='AbortError')return}
 try{await navigator.clipboard.writeText(text+' '+url);sb.lastChild.textContent='Link copied'}catch{sb.lastChild.textContent=url}};
</script></body></html>`;
}
