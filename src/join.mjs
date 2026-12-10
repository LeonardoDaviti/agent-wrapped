// --join: put this wrap on the public leaderboard in one step.
// 1) `gh` signed in → file the join issue directly (the issue author is the identity; the leaderboard bot does the rest).
// 2) otherwise → open the pre-filled issue page in the browser: the user only presses "Create".
// The payload is exactly the page's share link (#d=): totals and the agent's lines, never prompts or project names.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = 'LeonardoDaviti/agent-wrapped';

/** the page's own share code (story.html blocks), so the payload is identical to the Join button's */
export function payloadOf(wrapped) {
  const tpl = fs.readFileSync(path.join(ROOT, 'page', 'story.html'), 'utf8');
  const block = name => new RegExp(`// <${name}>[^\\n]*\\n([\\s\\S]*?)// </${name}>`).exec(tpl)[1];
  const QR = new Function(block('qr') + '\nreturn QR;')();
  const B64U = new Function(block('b64u') + '\nreturn B64U;')();
  const { compact } = new Function('QR', 'B64U', block('share') + '\nreturn { compact };')(QR, B64U);
  return B64U.enc(JSON.stringify(compact(wrapped)));
}

export const issueBody = payload => `### Your wrap\n\n${payload}\n\n### Leave\n\n- [ ] Remove me from the leaderboard\n`;
export const issueTitle = w => `Leaderboard: @${w.handle?.github || 'join'}`;
export const issueURL = (w, payload) => `https://github.com/${REPO}/issues/new?template=leaderboard.yml&title=${encodeURIComponent(issueTitle(w))}&wrap=${payload}`;

const run = (cmd, args, input) => new Promise(res => {
  const p = execFile(cmd, args, { timeout: 20000 }, (err, stdout, stderr) => res({ ok: !err, out: String(stdout || '').trim(), err: String(stderr || err?.message || '').trim() }));
  if (input != null) { p.stdin.end(input); }
});

/** → { via: 'gh' | 'browser', url } */
export async function join(wrapped, { open } = {}) {
  const payload = payloadOf(wrapped);
  const gh = await run('gh', ['issue', 'create', '--repo', REPO, '--title', issueTitle(wrapped), '--body-file', '-'], issueBody(payload));
  if (gh.ok && /^https:\/\/github\.com\//.test(gh.out)) return { via: 'gh', url: gh.out };
  const url = issueURL(wrapped, payload);
  if (open) open(url);
  return { via: 'browser', url, reason: gh.err.split('\n')[0] || 'gh not available' };
}
