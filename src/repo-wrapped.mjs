// Repo Wrapped (site/repo-wrapped.html): Agent Wrapped's own year — releases, commits, npm downloads, stars, community —
// from scripts/repo-data.mjs. Same slide engine as Leaderboard Wrapped (src/slides.mjs).
import { logos } from './render.mjs';
import { esc, big, av, count, slidesPage, shareSlide, avatar } from './slides.mjs';
import { NAMES, logoOf } from './common.mjs';

const DAY = 864e5;
const HARNESSES = Object.entries(NAMES);
const fmtDay = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** the repo's year as slide facts (pure; tested) */
export function repoFacts(D) {
  const start = (D.created && D.created.startsWith(String(D.year)) ? D.created : `${D.year}-01-01`).slice(0, 10);
  const fetched = (D.fetched || new Date().toISOString()).slice(0, 10), yEnd = `${D.year}-12-31`;
  const end = fetched < yEnd ? fetched : yEnd;
  const days = []; for (let t = Date.parse(start); t <= Date.parse(end); t += DAY) days.push(new Date(t).toISOString().slice(0, 10));
  // the repo's real age (since it was created), not the length of this year's window
  const age = Math.max(1, Math.floor((Date.parse(end) - Date.parse((D.created || start).slice(0, 10))) / DAY) + 1);
  const per = (list, key) => { const m = Object.fromEntries(days.map(d => [d, 0])); for (const x of list) { const d = key(x).slice(0, 10); if (d in m) m[d]++; } return days.map(d => [d, m[d]]); };
  const human = D.commits.filter(c => !c.bot);
  const commitDays = per(human, c => c.date);
  const busiest = commitDays.reduce((a, x) => (x[1] > a[1] ? x : a), ['', 0]);
  const hours = Array(24).fill(0); for (const c of human) hours[new Date(c.date).getUTCHours()]++;
  // commits by day × hour (the share card's heatmap)
  const dayIx = Object.fromEntries(days.map((d, i) => [d, i])), grid = days.map(() => Array(24).fill(0));
  for (const c of human) { const i = dayIx[c.date.slice(0, 10)]; if (i != null) grid[i][new Date(c.date).getUTCHours()]++; }
  const npmMap = Object.fromEntries(D.npm); const npmDays = days.map(d => [d, npmMap[d] || 0]);
  const downloads = D.npm.reduce((a, x) => a + x[1], 0);
  const bestNpm = npmDays.reduce((a, x) => (x[1] > a[1] ? x : a), ['', 0]);
  const issues = D.issues.filter(i => !i.pr), prs = D.issues.filter(i => i.pr);
  const joins = issues.filter(i => /^Leaderboard/i.test(i.title));
  const owner = D.repo.split('/')[0].toLowerCase();
  const outside = prs.filter(p => p.merged && p.login.toLowerCase() !== owner && !/\[bot\]$/i.test(p.login));
  const people = {}; for (const p of outside) (people[p.login] ||= []).push(p.title);
  return {
    year: D.year, repo: D.repo, pkg: D.pkg, born: start, age, span: Math.max(1, days.length),
    releases: D.releases, first: D.releases[0] || null, last: D.releases.at(-1) || null,
    grid, commits: human.length, botCommits: D.commits.length - human.length, commitDays, busiest, peakHour: hours.indexOf(Math.max(...hours)),
    downloads, npmDays, bestNpm, perDay: downloads / Math.max(1, D.npm.length),
    // stars this year; when the stargazer list couldn't be read (it needs a signed-in user), a repo born this year counts them all
    stars: (D.starDates || []).length || ((D.created || '').startsWith(String(D.year)) ? D.stars || 0 : 0), starsAll: D.stars, stargazers: D.stargazers || [], forks: D.forks,   // stars this year
    issues: issues.length, joins: joins.length, otherIssues: issues.length - joins.length,
    contributors: Object.entries(people).map(([login, titles]) => ({ login, titles })), harnesses: HARNESSES,
  };
}

const cols = (series, color, labelEvery = 0) => {
  const max = Math.max(1, ...series.map(x => x[1]));
  return `<div class="cols" style="--c:${color}">${series.map(([d, v], i) => `<i style="--h:${(v / max * 100).toFixed(1)}%;--d:${i}" title="${fmtDay(d)}: ${v}">${labelEvery && i % labelEvery === 0 ? `<s>${fmtDay(d)}</s>` : ''}</i>`).join('')}</div>`;
};

export function repoWrappedHTML(D, { base = '' } = {}) {
  const F = repoFacts(D), L = logos(), S = [];
  const every = Math.max(1, Math.ceil(F.span / 6));
  S.push(`<section class="s hero"><p class="k">Agent Wrapped · the repo</p><h1>Repo<br><em>${F.year}</em></h1>
<p class="lead">${esc(F.repo)} is ${F.age} day${F.age === 1 ? '' : 's'} old. It had a year anyway.</p><div class="stripe"><i></i><i></i><i></i><i></i><i></i><i></i></div><p class="k hint">scroll ↓</p></section>`);
  if (F.releases.length) S.push(`<section class="s"><p class="k">Releases</p><p class="huge">${count(F.releases.length, 'int')}</p><p class="k">versions shipped</p>
<div class="tl">${F.releases.map((r, i) => `<span class="v${/^v\d+\.\d+\.0$/.test(r.tag) ? ' major' : ''}" style="--d:${i}">${esc(r.tag)}</span>`).join('')}</div>
<p class="lead">From ${esc(F.first.tag)} on ${fmtDay(F.first.date.slice(0, 10))} to ${esc(F.last.tag)} on ${fmtDay(F.last.date.slice(0, 10))}. That's ${(F.releases.length / F.span).toFixed(1)} a day.</p></section>`);
  if (F.commits) S.push(`<section class="s"><p class="k">Commits</p><p class="huge">${count(F.commits, 'int')}</p><p class="k">by hand (and agents) · ${F.botCommits} by the leaderboard bot</p>
${cols(F.commitDays, '#d6ff3d', every)}<p class="lead">Busiest day: ${fmtDay(F.busiest[0])}, ${F.busiest[1]} commits. Peak hour ${String(F.peakHour).padStart(2, '0')}:00 UTC.</p></section>`);
  if (F.downloads) S.push(`<section class="s"><p class="k">npm · ${esc(F.pkg)}</p><p class="huge">${count(F.downloads, 'int')}</p><p class="k">downloads</p>
${cols(F.npmDays, '#ff4fb4', every)}<p class="lead">Best day: ${fmtDay(F.bestNpm[0])}, ${F.bestNpm[1].toLocaleString('en-US')} downloads. About ${Math.round(F.perDay).toLocaleString('en-US')} on a day with any.</p></section>`);
  if (F.stars) S.push(`<section class="s"><p class="k">Stars</p><p class="huge">${count(F.stars, 'int')}</p><p class="k">${F.starsAll > F.stars ? `new stars this year · ${F.starsAll} in all` : 'people starred it'}</p>
<div class="gaz">${F.stargazers.slice(0, 40).map((l, i) => `<a href="https://github.com/${encodeURIComponent(l)}" style="--d:${i}" title="@${esc(l)}">${av(l, 44)}</a>`).join('')}</div>
${F.forks ? `<p class="lead">and ${F.forks} fork${F.forks === 1 ? '' : 's'}.</p>` : ''}</section>`);
  if (F.contributors.length) S.push(`<section class="s"><p class="k">Community</p><h2>Outside help</h2>
<div class="pr">${F.contributors.map((c, i) => `<div class="pc" style="--d:${i}">${av(c.login, 64)}<div><b>@${esc(c.login)}</b>${c.titles.map(t => `<span>${esc(t)}</span>`).join('')}</div></div>`).join('')}</div>
<p class="lead">${F.contributors.length === 1 ? 'One person' : F.contributors.length + ' people'} sent code that shipped.</p></section>`);
  S.push(`<section class="s"><p class="k">Issues</p><p class="huge">${count(F.issues, 'int')}</p><p class="k">opened</p>
<p class="lead">${F.joins} were people joining the leaderboard. ${F.otherIssues ? `${F.otherIssues} ${F.otherIssues === 1 ? 'was' : 'were'} everything else.` : 'Nobody filed a bug. Suspicious.'}</p></section>`);
  S.push(`<section class="s"><p class="k">Harnesses it reads</p><p class="huge">${count(F.harnesses.length, 'int')}</p>
<div class="hz">${F.harnesses.map(([id, label], i) => `<span style="--d:${i}" title="${esc(label)}">${logoOf(L, id)}<b>${esc(label)}</b></span>`).join('')}</div></section>`);
  S.push(repoShare(F, base));
  S.push(`<section class="s end"><p class="k">Your turn</p><h2>Wrap your year</h2><code>npx wrapped-agents</code>
<div class="acts"><a class="btn" href="https://github.com/${esc(F.repo)}">Star it on GitHub</a><a class="btn alt" href="leaderboard-wrapped.html">Leaderboard Wrapped</a></div></section>`);
  return slidesPage({ title: `Repo Wrapped ${F.year} · Agent Wrapped`, canonical: `${base}repo-wrapped.html`, image: `${base}og-leaderboard.png`, sections: S, extraCss: CSS,
    description: `Agent Wrapped's own ${F.year}: ${F.releases.length} releases, ${F.commits} commits, ${F.downloads.toLocaleString('en-US')} npm downloads and ${F.stars} stars in ${F.age} days.` });
}

const CSS = `
.cols{width:min(720px,100%);height:150px;display:flex;align-items:flex-end;gap:3px;margin:16px 0 6px;position:relative}
.cols i{flex:1;height:var(--h);min-height:3px;background:var(--c);border-radius:4px 4px 1px 1px;position:relative;transform-origin:bottom;transform:scaleY(0);transition:transform .8s cubic-bezier(.34,1.3,.64,1);transition-delay:calc(var(--d) * 22ms + .25s)}
.s.on .cols i{transform:none}
.cols s{position:absolute;top:calc(100% + 8px);left:0;font:700 10px/1 'Commit Mono',monospace;color:#8f8c84;text-decoration:none;white-space:nowrap}
.tl{display:flex;flex-wrap:wrap;justify-content:center;gap:6px;max-width:720px;margin:10px 0}
.tl .v{font:700 12px/1 'Commit Mono',monospace;padding:7px 9px;border-radius:999px;background:#1b1b1b;box-shadow:inset 0 0 0 1px #f3f0e81f;color:#cfcac0;opacity:0;transform:translateY(10px) scale(.9);transition:opacity .4s,transform .6s cubic-bezier(.34,1.5,.64,1);transition-delay:calc(var(--d) * 45ms + .3s)}
.tl .v.major{background:#d6ff3d;color:#0b0b0b;box-shadow:none}.s.on .tl .v{opacity:1;transform:none}
.gaz{display:flex;flex-wrap:wrap;justify-content:center;gap:10px;max-width:560px;margin:12px 0}
.gaz a{opacity:0;transform:scale(.4) rotate(-12deg);transition:opacity .4s,transform .7s cubic-bezier(.34,1.6,.64,1);transition-delay:calc(var(--d) * 60ms + .3s)}.s.on .gaz a{opacity:1;transform:none}
.gaz .av{border-radius:50%;box-shadow:0 0 0 2px #0b0b0b,0 0 0 3px #d6ff3d55}
.pr{display:flex;flex-direction:column;gap:12px;margin:14px 0;text-align:left;max-width:600px}
.pc{display:flex;gap:16px;align-items:center;padding:16px 18px;border-radius:20px;background:#141414;box-shadow:inset 0 0 0 1px #f3f0e81f;opacity:0;transform:translateX(-20px);transition:opacity .5s,transform .7s cubic-bezier(.23,1,.32,1);transition-delay:calc(var(--d) * .12s + .3s)}
.s.on .pc{opacity:1;transform:none}.pc b{display:block;font:900 20px/1.1 'Mona Sans';margin-bottom:6px}.pc span{display:block;color:#cfcac0;font-size:15px}
.hz{display:grid;grid-template-columns:repeat(5,1fr);gap:12px;max-width:640px;margin-top:14px}
.hz span{display:flex;flex-direction:column;align-items:center;gap:8px;padding:14px 8px;border-radius:16px;background:#141414;box-shadow:inset 0 0 0 1px #f3f0e81f;opacity:0;transform:translateY(16px);transition:opacity .4s,transform .7s cubic-bezier(.34,1.4,.64,1);transition-delay:calc(var(--d) * 50ms + .25s)}
.s.on .hz span{opacity:1;transform:none}.hz span>:first-child{width:34px!important;height:34px!important;flex:none}.hz b{font:700 12px/1.1 'Mona Sans';color:#cfcac0}
@media (max-width:560px){.hz{grid-template-columns:repeat(3,1fr)}.cols{height:110px;gap:2px}}
@media (prefers-reduced-motion:reduce){.cols i,.tl .v,.gaz a,.pc,.hz span{transition:none!important;opacity:1!important;transform:none!important}}
`;

// ---- share card: a bento poster made of the slides themselves (same type, colours and charts as the page)
const k = n => n >= 1e4 ? (n / 1e3).toFixed(1) + 'K' : n.toLocaleString('en-US');
const dd = s => new Date(s + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

export function repoCard(F, L) {
  const bars = (series, c) => { const m = Math.max(1, ...series.map(x => x[1])); return `<div class="bb" style="--c:${c}">${series.map(([, v]) => `<i style="--h:${Math.max(3, v / m * 100).toFixed(1)}%"></i>`).join('')}</div>`; };
  const t = [];
  t.push(`<div class="t hd"><span class="k">Agent Wrapped</span><b>Repo<br>Wrapped</b><em>${F.year}</em><span class="k">${esc(F.repo)} · ${F.age} days old</span></div>`);
  if (F.releases.length) t.push(`<div class="t rel"><span class="k">Releases</span><b class="n">${F.releases.length}</b><div class="rv">${F.releases.map(r => `<i class="${/^v\d+\.\d+\.0$/.test(r.tag) ? 'mj' : ''}">${esc(r.tag)}</i>`).join('')}</div></div>`);
  if (F.commits) t.push(`<div class="t com"><span class="k">Commits</span><b class="n">${F.commits}</b>${bars(F.commitDays, '#d6ff3d')}</div>`);
  if (F.downloads) t.push(`<div class="t npm"><span class="k">npm downloads</span><b class="n pk">${k(F.downloads)}</b>${bars(F.npmDays, '#ff4fb4')}</div>`);
  if (F.stars) t.push(`<div class="t st"><span class="k">Stars</span><b class="n">${F.stars}</b><div class="gz">${F.stargazers.slice(0, 12).map(l => avatar(l)).join('')}</div></div>`);
  t.push(`<div class="t rh"><span class="k">Reads ${F.harnesses.length} agents</span><div class="rl">${F.harnesses.map(([id]) => `<span>${logoOf(L, id)}</span>`).join('')}</div></div>`);
  t.push(`<div class="t cta"><span class="k">Wrap your year</span><b>npx wrapped-agents</b></div>`);
  return t.join('');
}

function repoShare(F, base) {
  const caption = `Agent Wrapped, ${F.age} days in: ${F.releases.length} releases, ${F.commits} commits, ${F.downloads.toLocaleString('en-US')} npm downloads, ${F.stars} stars. Wrap your year with AI coding agents:`;
  return shareSlide({ kind: 'rp', title: 'Share the repo', card: repoCard(F, logos()), cardCss: RP_CSS, caption, url: `https://github.com/${F.repo}`, file: `repo-wrapped-${F.year}` });
}

export const RP_CSS = `
.card,.card *{box-sizing:border-box}.card{text-align:left;line-height:1.2;font-size:16px}
.card.rp{background:#0b0b0b;color:#f3f0e8;font-family:'Mona Sans';position:relative;overflow:hidden;padding:56px;display:grid;gap:18px;
  grid-template-columns:1fr 1fr;grid-template-rows:1.62fr .95fr 1.1fr 1.1fr .4fr;grid-template-areas:'hd hd' 'rel rel' 'com npm' 'st rh' 'cta cta'}
.card.rp::before{content:'';position:absolute;inset:0;background:radial-gradient(55% 35% at 100% 0%,#2f3bff40,transparent),radial-gradient(45% 30% at 0% 100%,#ff4fb430,transparent),radial-gradient(40% 25% at 0% 30%,#d6ff3d14,transparent)}
.card.rp .t{position:relative;border-radius:32px;background:#151515;box-shadow:inset 0 0 0 2px #f3f0e814;padding:30px 34px;display:flex;flex-direction:column;gap:12px;overflow:hidden;min-width:0;min-height:0}
.card.rp .k{font:700 20px/1 'Commit Mono',monospace;letter-spacing:.16em;text-transform:uppercase;color:#8f8c84}
.card.rp .n{font:900 150px/.82 'Mona Sans';letter-spacing:-.055em;color:#d6ff3d}.card.rp .n.pk{color:#ff4fb4}
.card.rp .hd{grid-area:hd;background:transparent;box-shadow:none;padding:6px 4px;justify-content:center}
.card.rp .hd b{font:900 150px/.84 'Mona Sans';letter-spacing:-.05em;text-transform:uppercase}
.card.rp .hd em{font:900 150px/.84 'Mona Sans';font-style:normal;letter-spacing:-.05em;color:#d6ff3d;margin-top:-6px}
.card.rp .hd .k:last-child{margin-top:10px}
.card.rp .rel{grid-area:rel;flex-direction:row;flex-wrap:wrap;align-items:flex-end;column-gap:30px}.card.rp .rel .k{width:100%}
.card.rp .rv{flex:1;display:flex;flex-wrap:wrap;gap:8px;align-content:flex-end;min-width:0}
.card.rp .rv i{font:700 21px/1 'Commit Mono',monospace;font-style:normal;padding:8px 10px;border-radius:999px;background:#222;color:#cfcac0}.card.rp .rv i.mj{background:#d6ff3d;color:#0b0b0b}
.card.rp .com{grid-area:com}.card.rp .npm{grid-area:npm}.card.rp .st{grid-area:st}.card.rp .rh{grid-area:rh}
.card.rp .com .n,.card.rp .npm .n,.card.rp .st .n{font-size:110px}
.card.rp .bb{flex:1;display:flex;align-items:flex-end;gap:4px;min-height:40px}.card.rp .bb i{flex:1;height:var(--h);background:var(--c);border-radius:4px 4px 1px 1px}
.card.rp .gz{display:flex;flex-wrap:nowrap;overflow:hidden;margin-top:auto;padding-left:12px}.card.rp .gz .ava{width:64px;height:64px;border-radius:50%;margin-left:-12px;box-shadow:0 0 0 4px #151515;object-fit:cover;background:#222}
.card.rp .rl{flex:1;display:grid;grid-template-columns:repeat(5,1fr);gap:10px;align-content:center}
.card.rp .rl span{aspect-ratio:1;border-radius:16px;background:#202020;display:grid;place-items:center}.card.rp .rl svg{width:56%;height:56%}
.card.rp .cta{grid-area:cta;background:#d6ff3d;color:#0b0b0b;box-shadow:none;flex-direction:row;align-items:center;justify-content:space-between}.card.rp .cta .k{color:#0b0b0b99}.card.rp .cta b{font:700 50px/1 'Commit Mono',monospace;letter-spacing:-.02em}
/* sizes */
.card.rp.f-portrait{padding:44px;gap:14px;grid-template-rows:1.05fr .9fr 1fr 1fr .4fr}.card.rp.f-portrait .hd b,.card.rp.f-portrait .hd em{font-size:104px}
.card.rp.f-portrait .n{font-size:110px}.card.rp.f-portrait .com .n,.card.rp.f-portrait .npm .n,.card.rp.f-portrait .st .n{font-size:84px}.card.rp.f-portrait .t{padding:24px 28px;border-radius:26px}.card.rp.f-portrait .cta{flex-direction:row;align-items:center;justify-content:space-between}.card.rp.f-portrait .cta b{font-size:36px}.card.rp.f-portrait .rv i{font-size:17px}
.card.rp.f-portrait .gz .ava{width:52px;height:52px}
.card.rp.f-square{padding:40px;gap:14px;grid-template-columns:1fr 1fr 1fr;grid-template-rows:1.15fr .72fr 1fr .3fr;grid-template-areas:'hd hd st' 'rel rel rel' 'com npm rh' 'cta cta cta'}
.card.rp.f-square .hd{display:grid;grid-template-columns:auto auto;justify-content:start;align-content:center;column-gap:22px}.card.rp.f-square .hd .k{grid-column:1/3}.card.rp.f-square .hd b,.card.rp.f-square .hd em{font-size:84px;align-self:end}.card.rp.f-square .t{padding:22px 24px;border-radius:24px;gap:8px}.card.rp.f-square .k{font-size:14px}
.card.rp.f-square .n{font-size:96px}.card.rp.f-square .com .n,.card.rp.f-square .npm .n,.card.rp.f-square .st .n{font-size:64px}
.card.rp.f-square .rv i{font-size:13px;padding:6px 7px}.card.rp.f-square .gz .ava{width:42px;height:42px;margin-left:-10px}.card.rp.f-square .rl{gap:6px}.card.rp.f-square .rl span{border-radius:10px}
.card.rp.f-square .cta{padding:0 26px}.card.rp.f-square .cta b{font-size:28px}.card.rp.f-square .rv i{font-size:16px;padding:6px 8px}.card.rp.f-square .rv{gap:5px}.card.rp.f-square .rel{column-gap:18px}
.card.rp.f-wide{padding:44px;gap:16px;grid-template-columns:1.3fr 1fr 1fr 1fr;grid-template-rows:1fr 1fr .36fr;grid-template-areas:'hd rel rel st' 'hd com npm rh' 'cta cta cta cta'}
.card.rp.f-wide .hd b,.card.rp.f-wide .hd em{font-size:86px}.card.rp.f-wide .t{padding:24px 28px;border-radius:26px;gap:8px}.card.rp.f-wide .k{font-size:15px}
.card.rp.f-wide .n{font-size:110px}.card.rp.f-wide .com .n,.card.rp.f-wide .npm .n,.card.rp.f-wide .st .n{font-size:76px}.card.rp.f-wide .rv i{font-size:14px;padding:6px 8px}
.card.rp.f-wide .gz .ava{width:46px;height:46px;margin-left:-10px}.card.rp.f-wide .rl{gap:8px}.card.rp.f-wide .rl span{border-radius:12px}
.card.rp.f-wide .cta{flex-direction:row;align-items:center;justify-content:space-between;padding:0 30px}.card.rp.f-wide .cta b{font-size:34px}
`;
