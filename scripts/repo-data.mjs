// Repo Wrapped data: the repo's year from the GitHub API and npm, written as one JSON for src/repo-wrapped.mjs.
// node scripts/repo-data.mjs [year] > repo.json   (token: GITHUB_TOKEN / GH_TOKEN, else `gh auth token`; public data only)
import { execFileSync } from 'node:child_process';

const REPO = 'LeonardoDaviti/agent-wrapped', PKG = 'wrapped-agents';
import { boardYear } from '../src/common.mjs';
const year = +(process.argv[2] || boardYear());   // last year through January (like the leaderboard), this year from February
let token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '';
if (!token) try { token = execFileSync('gh', ['auth', 'token'], { encoding: 'utf8' }).trim(); } catch {}

async function gh(url, accept = 'application/vnd.github+json') {
  const u = url.startsWith('http') ? url : `https://api.github.com/${url}`, h = { accept, 'user-agent': 'agent-wrapped-site' };
  let r = await fetch(u, { headers: { ...h, ...(token ? { authorization: `Bearer ${token}` } : {}) } });
  // the Actions token is refused on some public endpoints (stargazers: 403): the data is public, so ask without it
  if ((r.status === 401 || r.status === 403) && token) r = await fetch(u, { headers: h });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return { json: await r.json(), next: (/<([^>]+)>;\s*rel="next"/.exec(r.headers.get('link') || '') || [])[1] };
}
async function all(url, accept) { const out = []; let u = url; for (let i = 0; u && i < 30; i++) { const { json, next } = await gh(u, accept); out.push(...json); u = next; } return out; }

const inYear = d => d && d.startsWith(String(year));
const [repo, stars, commits, issues, releases] = await Promise.all([
  gh(`repos/${REPO}`).then(r => r.json),
  all(`repos/${REPO}/stargazers?per_page=100`, 'application/vnd.github.star+json').catch(e => (console.error('stargazers skipped: ' + e.message), [])),
  all(`repos/${REPO}/commits?per_page=100&since=${year}-01-01T00:00:00Z&until=${year + 1}-01-01T00:00:00Z`),
  all(`repos/${REPO}/issues?state=all&per_page=100&since=${year}-01-01T00:00:00Z`),
  all(`repos/${REPO}/releases?per_page=100`),
]);
let npm = [];
try { const r = await fetch(`https://api.npmjs.org/downloads/range/${year}-01-01:${year}-12-31/${PKG}`); if (r.ok) npm = (await r.json()).downloads || []; } catch {}

const data = {
  year, repo: REPO, pkg: PKG, created: repo.created_at, fetched: new Date().toISOString(),
  stars: repo.stargazers_count, forks: repo.forks_count,
  starDates: stars.map(s => s.starred_at).filter(inYear).sort(),
  stargazers: stars.filter(s => inYear(s.starred_at)).sort((a, b) => a.starred_at.localeCompare(b.starred_at)).map(s => s.user.login),
  commits: commits.map(c => ({ date: c.commit.author.date, login: c.author?.login || c.commit.author.name, bot: /\[bot\]$/i.test(c.author?.login || '') || /\[bot\]$|^agent-wrapped-bot$/i.test(c.commit.author.name || ''), msg: c.commit.message.split('\n')[0].slice(0, 120) })),
  issues: issues.filter(i => inYear(i.created_at)).map(i => ({ n: i.number, pr: !!i.pull_request, login: i.user.login, title: i.title.slice(0, 120), created: i.created_at, closed: i.closed_at, merged: i.pull_request?.merged_at || null })),
  releases: releases.filter(r => !r.draft && inYear(r.published_at)).map(r => ({ tag: r.tag_name, date: r.published_at })).sort((a, b) => a.date.localeCompare(b.date)),
  npm: npm.filter(d => d.downloads > 0).map(d => [d.day, d.downloads]),
};
process.stdout.write(JSON.stringify(data));
