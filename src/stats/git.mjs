// Extras (CONTRACT §3) from local git history. Read-only: only `git log`, `git show --shortstat`,
// `git config --get`, `git remote get-url`, and (if gh is installed AND already logged in) `gh auth status`
// + `gh pr list`. Never writes, never creates anything. Whole run is capped by a deadline (default 20 s).
import { execFile } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

export const ROOTS = ['Documents', 'Projects', 'code', 'src', 'dev'];
const SKIP = new Set(['node_modules', '.git', '.cache', '.venv', 'venv', '__pycache__', 'target', 'dist', 'build', '.next', 'vendor', 'Library', '.Trash']);

/** classify a Co-Authored-By trailer (or a footer line) to an agent key */
export function agentOf(s) {
  const t = String(s).toLowerCase();
  if (/claude|anthropic/.test(t)) return 'claude';
  if (/codex|openai|chatgpt|\bgpt-/.test(t)) return 'codex';
  if (/mistral|vibe|devstral/.test(t)) return 'vibe';
  if (/\bpi\b|pi coding agent|pi-agent|mariozechner/.test(t)) return 'pi';
  if (/cursor/.test(t)) return 'cursor';
  if (/copilot/.test(t)) return 'copilot';
  if (/gemini/.test(t)) return 'gemini';
  if (/opencode/.test(t)) return 'opencode';
  if (/aider/.test(t)) return 'aider';
  if (/devin/.test(t)) return 'devin';
  if (/jules/.test(t)) return 'jules';
  return null;
}

/** agents credited by one commit body (each agent counted once per commit) */
export function agentsInBody(body) {
  const out = new Set();
  for (const m of String(body).matchAll(/^\s*co-authored-by:\s*(.+)$/gim)) { const a = agentOf(m[1]); if (a) out.add(a); }
  if (/generated with \[?claude code/i.test(body)) out.add('claude');
  if (/generated with \[?codex/i.test(body)) out.add('codex');
  return out;
}

export const isRevert = subject => /^revert\b/i.test(String(subject).trim());

function run(cmd, args, { cwd, timeout, maxBuffer = 64 << 20 } = {}) {
  return new Promise(resolve => {
    if (timeout <= 0) return resolve({ ok: false, out: '' });
    execFile(cmd, args, { cwd, timeout, maxBuffer, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GH_PROMPT_DISABLED: '1', GIT_OPTIONAL_LOCKS: '0' } },
      (err, stdout) => resolve({ ok: !err, out: stdout || '' }));
  });
}

/** git repos under the roots, max depth 4, skipping node_modules & co. Stops descending into a repo. */
export async function findRepos(roots, { maxDepth = 4, deadline = Infinity } = {}) {
  const repos = [];
  async function walk(dir, depth) {
    if (Date.now() > deadline) return;
    let ents;
    try { ents = await readdir(dir, { withFileTypes: true }); } catch { return; }
    if (ents.some(e => e.name === '.git')) { repos.push(dir); return; }
    if (depth >= maxDepth) return;
    await Promise.all(ents.filter(e => e.isDirectory() && !e.isSymbolicLink() && !SKIP.has(e.name) && !e.name.startsWith('.'))
      .map(e => walk(path.join(dir, e.name), depth + 1)));
  }
  for (const r of roots) await walk(r, 0);
  return [...new Set(repos)];
}

async function pool(items, n, fn) {
  const out = []; let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } }));
  return out;
}

/**
 * → Extras { commits: { total, coAuthored }, prs: { total, byAgent } | null, reverts: { count, biggestLines } } or null
 * opts: { home, year, roots?, email?, timeoutMs = 20000, gh = true, git = 'git' }
 */
export async function collectExtras({ home = os.homedir(), year = new Date().getFullYear(), roots, email, timeoutMs = 20000, gh = true, git = 'git' } = {}) {
  const deadline = Date.now() + timeoutMs;
  const left = () => deadline - Date.now();
  if (!email) {
    const r = await run(git, ['config', '--global', '--get', 'user.email'], { timeout: Math.min(3000, left()) });
    if (!r.ok) return null;                                   // git missing or no global email
    email = r.out.trim();
  }
  if (!email) return null;
  const me = email.toLowerCase();
  const dirs = (roots || ROOTS.map(r => path.join(home, r)));
  const repos = await findRepos([...new Set(dirs)], { deadline: deadline - 2000 });

  const prsP = gh ? collectPrs(repos, year, { deadline, git }) : Promise.resolve(null);   // runs alongside git log
  const seen = new Set(), coAuthored = {}, revertsAt = [];
  let total = 0;
  const since = `${year}-01-01T00:00:00`, until = `${year + 1}-01-01T00:00:00`;
  await pool(repos, 6, async repo => {
    const r = await run(git, ['-c', 'log.showSignature=false', 'log', '--all', '--no-merges', `--since=${since}`, `--until=${until}`, '--format=%H%x1f%ae%x1f%s%x1f%b%x1e'], { cwd: repo, timeout: Math.max(0, Math.min(8000, left() - 1500)) });
    if (!r.ok && !r.out) return;
    for (const rec of r.out.split('\x1e')) {
      const [hash, ae, subject, body] = rec.replace(/^\s+/, '').split('\x1f');
      if (!hash || !ae || ae.toLowerCase() !== me || seen.has(hash)) continue;
      seen.add(hash); total++;
      for (const a of agentsInBody(body || '')) coAuthored[a] = (coAuthored[a] || 0) + 1;
      if (isRevert(subject)) revertsAt.push([repo, hash]);
    }
  });

  // biggest revert: changed lines (insertions + deletions), capped at 60 lookups
  let biggestLines = null;
  await pool(revertsAt.slice(0, 60), 6, async ([repo, hash]) => {
    const r = await run(git, ['show', '--shortstat', '--format=', hash], { cwd: repo, timeout: Math.max(0, Math.min(3000, left() - 1500)) });
    if (!r.ok) return;
    const ins = +(r.out.match(/(\d+) insertion/) || [0, 0])[1], del = +(r.out.match(/(\d+) deletion/) || [0, 0])[1];
    if (biggestLines == null || ins + del > biggestLines) biggestLines = ins + del;
  });

  const prs = await prsP;
  return { commits: { total, coAuthored }, prs, reverts: { count: revertsAt.length, biggestLines } };
}

/** GitHub remote "owner/name" from a remote url, or null */
export function ghSlug(url) {
  const m = String(url).trim().match(/github\.com[:/]+([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i);
  return m ? `${m[1]}/${m[2]}` : null;
}

/** read-only PR count; null unless gh is installed and already authenticated.
 *  One `gh search prs --author @me` call (fast), falling back to `gh pr list` per repo; only repos found locally count. */
async function collectPrs(repos, year, { deadline, git }) {
  const left = () => deadline - Date.now();
  if (left() < 3000) return null;
  const [auth] = await Promise.all([run('gh', ['auth', 'status'], { timeout: Math.min(5000, left()) })]);
  if (!auth.ok) return null;
  const slugs = new Set();
  await pool(repos, 8, async repo => {
    const r = await run(git, ['remote', 'get-url', 'origin'], { cwd: repo, timeout: Math.min(2000, left()) });
    const s = r.ok && ghSlug(r.out); if (s) slugs.add(s.toLowerCase());
  });
  if (!slugs.size) return null;
  let total = 0; const byAgent = {};
  const count = (pr, branch) => {
    if (!String(pr.createdAt || '').startsWith(`${year}-`)) return;
    total++;
    const agents = agentsInBody(pr.body || '');
    const br = String(branch || '').toLowerCase().match(/^(claude|codex|cursor|copilot|devin|jules|vibe|pi)[/-]/);
    if (br) agents.add(br[1]);
    for (const a of agents) byAgent[a] = (byAgent[a] || 0) + 1;
  };
  const s = await run('gh', ['search', 'prs', '--author', '@me', '--created', `${year}-01-01..${year}-12-31`, '--limit', '1000', '--json', 'repository,createdAt,body'], { timeout: left() - 500 });
  if (s.ok) {
    try {
      for (const pr of JSON.parse(s.out)) if (slugs.has(String(pr.repository?.nameWithOwner || '').toLowerCase())) count(pr, null);
      return { total, byAgent };
    } catch { /* fall through */ }
  }
  let any = false;
  await pool([...slugs], 4, async slug => {
    if (left() < 1500) return;
    const r = await run('gh', ['pr', 'list', '--repo', slug, '--author', '@me', '--state', 'all', '--limit', '500', '--json', 'createdAt,body,headRefName'], { timeout: Math.min(8000, left() - 1000) });
    if (!r.ok) return;
    let list; try { list = JSON.parse(r.out); } catch { return; }
    any = true;
    for (const pr of list) count(pr, pr.headRefName);
  });
  return any ? { total, byAgent } : null;
}
