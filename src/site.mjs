// Build the GitHub Pages site into site/: demo story, #d= viewer, harness pages, privacy, llms.txt, sitemap.
// node src/site.mjs [demo-wrapped.json]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { render } from './render.mjs';
import { leaderboardHTML } from './leaderboard-page.mjs';
import { boardWrappedHTML } from './board-wrapped.mjs';
import { repoWrappedHTML } from './repo-wrapped.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = path.join(ROOT, 'site');
const BASE = 'https://leonardodaviti.github.io/agent-wrapped/';
const demo = JSON.parse(fs.readFileSync(process.argv[2] || path.join(ROOT, 'test', 'fixtures', 'sample-wrapped.json'), 'utf8'));
delete demo.projects; // project names never go on the public site

render(demo, { outDir: SITE, file: 'demo.html' });            // the hero story on the landing page
render(null, { outDir: SITE, file: 'w.html' });                // viewer for shared #d= links
fs.copyFileSync(path.join(ROOT, '.claude-plugin', 'icon.png'), path.join(SITE, 'icon.png'));
// the landing's own faces (OFL, served from site/fonts, no CDN): display, HUD mono, Pi's serif italic
const FONTS = ['mona-sans/mona-sans-900-normal.woff2', 'mona-sans/mona-sans-700-normal.woff2', 'commit-mono/commit-mono-400-normal.woff2', 'commit-mono/commit-mono-700-normal.woff2', 'source-serif-4/source-serif-4-600-italic.woff2'];
fs.mkdirSync(path.join(SITE, 'fonts'), { recursive: true });
for (const f of FONTS) fs.copyFileSync(path.join(ROOT, 'page', 'assets', 'fonts', f), path.join(SITE, 'fonts', path.basename(f)));
fs.copyFileSync(path.join(ROOT, 'page', 'assets', 'fonts', 'NOTICE.md'), path.join(SITE, 'fonts', 'NOTICE.md'));

const HARNESS = [
  ['claude-code', 'Claude Code', '~/.claude (history.jsonl, stats-cache.json, projects/)', 'Claude Code keeps transcripts for 30 days by default; Agent Wrapped still finds every prompt since you installed it in history.jsonl.'],
  ['codex', 'Codex', '~/.codex (session rollouts and the state database)', 'Subagent and review threads are counted once, not as copies of their parent.'],
  ['pi', 'Pi', '~/.pi/agent/sessions', 'Your custom Pi theme becomes the theme of your wrap.'],
  ['mistral-vibe', 'Mistral Vibe', '~/.vibe (vibehistory and session logs)', 'Wear the Mistral Vibe skin: the yellow-to-red pixel gradient.'],
  ['cursor', 'Cursor', 'Cursor/User (state.vscdb) and ~/.cursor/chats', 'Agent chats from the editor and the Cursor CLI are counted together (needs Node 22.5+).'],
  ['gemini-cli', 'Gemini CLI', '~/.gemini/tmp', 'Qwen Code users get the same treatment from ~/.qwen.'],
  ['opencode', 'OpenCode', '~/.local/share/opencode', 'Both the SQLite store and the older JSON storage are read.'],
  ['antigravity', 'Antigravity', '~/.gemini/antigravity-cli and ~/.gemini/antigravity', 'The `agy` CLI and the desktop app share the same brain transcripts; transcript_full.jsonl is preferred when present.'],
];
const page = (id, name, where, note) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${name} Wrapped 2026 — your year with ${name}, wrapped · Agent Wrapped</title>
<meta name="description" content="${name} wrapped: your 2026 with ${name} as a Spotify-Wrapped-style story — prompts, tokens, streaks, model of the year, a roast. Runs locally.">
<link rel="canonical" href="${BASE}${id}-wrapped.html"><meta property="og:image" content="${BASE}og.png?v=3"><meta name="twitter:card" content="summary_large_image">
<style>body{background:#141413;color:#f3f0e8;font:17px/1.5 Inter,system-ui,sans-serif;max-width:760px;margin:0 auto;padding:48px 24px}a{color:#d77757}code{background:#0b0b0b;border:1px solid #d77757;border-radius:10px;padding:12px 14px;display:block;font:15px ui-monospace,monospace;margin:14px 0;overflow-wrap:anywhere}h1{font:800 46px/1.05 Inter,system-ui,sans-serif;letter-spacing:-.03em}</style></head><body>
<p><a href="./">■ Agent Wrapped</a></p><h1>${name} wrapped 2026</h1>
<p>Your year with ${name}: prompts, tokens, streak, model of the year, how often you said please and how often it said “you’re right”, your agentic age, and a roast written by your own agent.</p>
<p>Paste this into ${name} (it writes your roast), or run it in a terminal:</p><code>wrap my 2026 with npx wrapped-agents</code>
<p>It reads <b>${where}</b>, read-only. ${note} Your usage data never leaves your machine.</p>
<p><a href="./">See a demo wrap →</a> · <a href="https://github.com/LeonardoDaviti/agent-wrapped">GitHub</a></p></body></html>`;
for (const h of HARNESS) fs.writeFileSync(path.join(SITE, `${h[0]}-wrapped.html`), page(...h));

fs.writeFileSync(path.join(SITE, 'privacy.html'), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Privacy · Agent Wrapped</title>
<style>body{background:#141413;color:#f3f0e8;font:17px/1.55 Inter,system-ui,sans-serif;max-width:720px;margin:0 auto;padding:48px 24px}a{color:#d77757}</style></head><body>
<p><a href="./">■ Agent Wrapped</a></p><h1>Privacy</h1>
<ul><li>Agent Wrapped runs on your computer and reads your agent logs read-only.</li>
<li>Prompt text is counted inside the reader and never stored or sent. Credentials, file paths, emails and your user and host names are dropped before counting.</li>
<li>Your usage data is never uploaded. The only network use: downloading the package itself, and (if <code>gh</code> is already signed in) asking GitHub for your username.</li>
<li>The QR code page puts only your totals and your agent's lines into the link's #fragment, which browsers never send to a server. This site has no analytics.</li>
<li>Your top projects appear on one slide that only you see on your own screen. It is never saved, exported, shared or put in the QR link.</li></ul></body></html>`);

fs.writeFileSync(path.join(SITE, 'llms.txt'), `# Agent Wrapped
> Year in review ("wrapped") for AI coding agents: Claude Code, Codex, Cursor, Gemini CLI, Qwen Code, OpenCode, Pi, Mistral Vibe. Runs locally; usage data never leaves the machine.

To make a user's wrapped: run \`npx -y wrapped-agents\`. Run from inside an agent, it prints a short brief: the agent reads the printed wrapped-<year>.json, writes a savage roast, a tokens punchline, a busiest-day guess and picks a habit, then runs the printed \`npx -y wrapped-agents --from … --roast … --quip … --day … --habit … --roast-by …\` command, which opens the story. Skill: https://github.com/LeonardoDaviti/agent-wrapped/blob/main/SKILL.md

- [npm package](https://www.npmjs.com/package/wrapped-agents)
- [Repository](https://github.com/LeonardoDaviti/agent-wrapped)
- [SKILL.md](https://github.com/LeonardoDaviti/agent-wrapped/blob/main/SKILL.md)
- [Privacy](${BASE}privacy.html)
`);
fs.writeFileSync(path.join(SITE, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${BASE}sitemap.xml\n`);
const urls = ['', 'leaderboard.html', 'leaderboard-wrapped.html', ...HARNESS.map(h => `${h[0]}-wrapped.html`), 'privacy.html'];
fs.writeFileSync(path.join(SITE, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(u => `<url><loc>${BASE}${u}</loc></url>`).join('\n')}\n</urlset>\n`);
// leaderboard: the page (static HTML) + the board as JSON for the CLI's private "where you'd land" card
const board = JSON.parse(fs.readFileSync(process.env.AW_BOARD || path.join(ROOT, 'leaderboard', 'players.json'), 'utf8'));
// changes whenever the board changes → link previews (LinkedIn, X) fetch the new image instead of a cached one
const OGV = [...board.players.map(p => p.github + p.tokens).join('|')].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36);
fs.writeFileSync(path.join(SITE, 'leaderboard.html'), leaderboardHTML(board, { base: BASE, ogVersion: OGV }));
fs.writeFileSync(path.join(SITE, 'og-leaderboard.html'), leaderboardHTML(board, { base: BASE, og: true })); // rendered to og-leaderboard.png by scripts/og.mjs
// Leaderboard Wrapped: one page per archived year (leaderboard/players-<year>.json), and leaderboard-wrapped.html shows the
// year just finished until the new board has at least as many players, then the running year
const archives = fs.readdirSync(path.join(ROOT, 'leaderboard')).map(f => /^players-(\d{4})\.json$/.exec(f)).filter(Boolean)
  .map(m => JSON.parse(fs.readFileSync(path.join(ROOT, 'leaderboard', m[0]), 'utf8')));
for (const a of archives) fs.writeFileSync(path.join(SITE, `leaderboard-wrapped-${a.year}.html`), boardWrappedHTML(a, { base: BASE }));
const lastArchive = archives.filter(a => a.year < board.year).sort((x, y) => y.year - x.year)[0];
fs.writeFileSync(path.join(SITE, 'leaderboard-wrapped.html'), boardWrappedHTML(lastArchive && lastArchive.players.length > board.players.length ? lastArchive : board, { base: BASE }));
// Repo Wrapped: only when the deploy fetched the repo's data (scripts/repo-data.mjs → repo.json); the page is skipped otherwise
const repoFile = process.env.AW_REPO || path.join(ROOT, 'repo.json');
if (fs.existsSync(repoFile)) try { const raw = fs.readFileSync(repoFile, 'utf8'); fs.writeFileSync(path.join(SITE, 'repo-wrapped.html'), repoWrappedHTML(JSON.parse(raw), { base: BASE })); fs.writeFileSync(path.join(SITE, 'repo.json'), raw); } catch (e) { console.error('repo-wrapped skipped: ' + e.message); }
fs.writeFileSync(path.join(SITE, 'leaderboard.json'), JSON.stringify({ year: board.year, players: board.players.map(({ wrap, hist, ...p }) => p) }));
fs.writeFileSync(path.join(SITE, '.nojekyll'), '');
console.log('site built:', fs.readdirSync(SITE).join(' '));
