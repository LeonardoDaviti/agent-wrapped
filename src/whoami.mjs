// Which agent harness is running us? (so the wrap wears the harness the user pasted the line into)
// 1) env markers the harnesses set for their shell tools, 2) process ancestry. Null when run from a plain terminal.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const ENV = [
  ['claude-code', e => e.CLAUDECODE === '1' || !!e.CLAUDE_CODE_ENTRYPOINT],
  ['gemini-cli', e => e.GEMINI_CLI === '1'],
  ['qwen-code', e => e.QWEN_CODE === '1'],
  ['opencode', e => e.OPENCODE === '1' || !!e.OPENCODE_SESSION],
  ['cursor', e => e.CURSOR_AGENT === '1' || !!e.CURSOR_TRACE_ID],
  ['codex', e => !!(e.CODEX_SANDBOX || e.CODEX_THREAD_ID || e.CODEX_SANDBOX_NETWORK_DISABLED)],
];
// executable or script basenames, as they appear in a process's argv[0] / argv[1]
const PROC = [
  ['claude-code', /^claude(\.exe)?$/], ['codex', /^codex(\.exe|-x86_64.*|-aarch64.*)?$/], ['cursor', /^cursor-agent$|^cursor$/i],
  ['gemini-cli', /^gemini$/], ['qwen-code', /^qwen$/], ['opencode', /^opencode$/], ['pi', /^pi$/], ['mistral-vibe', /^vibe(-acp)?$/],
];
const base = s => String(s || '').split(/[\\/]/).pop();

function ancestry(maxDepth = 12) {
  const out = []; let pid = process.ppid;
  for (let i = 0; i < maxDepth && pid > 1; i++) {
    let argv = [], ppid = 0;
    try {
      if (process.platform === 'linux') {
        argv = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0').filter(Boolean);
        ppid = +fs.readFileSync(`/proc/${pid}/stat`, 'utf8').replace(/^.*\)\s+\S+\s+/, '').split(' ')[0];
      } else if (process.platform === 'darwin') {
        const r = execFileSync('ps', ['-o', 'ppid=,command=', '-p', String(pid)], { encoding: 'utf8', timeout: 500 }).trim();
        const m = r.match(/^(\d+)\s+(.*)$/); if (!m) break; ppid = +m[1]; argv = m[2].split(/\s+/);
      } else break;
    } catch { break; }
    out.push(argv.slice(0, 2).map(base)); pid = ppid;
  }
  return out;
}

/** → harness id or null */
export function currentHarness(env = process.env, chain = null) {
  for (const [id, t] of ENV) if (t(env)) return id;
  for (const argv of chain || ancestry()) for (const [id, re] of PROC) if (argv.some(a => re.test(a))) return id;
  return null;
}
