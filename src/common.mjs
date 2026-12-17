// Shared by the CLI, the leaderboard bot and the site: harness names, logo fallbacks, and the board's year rule.
export const NAMES = { 'claude-code': 'Claude Code', codex: 'Codex', cursor: 'Cursor', 'gemini-cli': 'Gemini CLI', 'qwen-code': 'Qwen Code', opencode: 'OpenCode', pi: 'Pi', openclaw: 'OpenClaw', antigravity: 'Antigravity', 'mistral-vibe': 'Mistral Vibe' };
/** a harness logo from render.mjs's logos(); harnesses without their own mark borrow a sibling's */
export const logoOf = (L, h) => L[h] || (h === 'antigravity' || h === 'qwen-code' ? L['gemini-cli'] : '') || '';
/** the year being ranked/wrapped at a moment (UTC): last year through January (its final syncs), this year from February */
export const boardYear = (now = new Date()) => now.getUTCMonth() === 0 ? now.getUTCFullYear() - 1 : now.getUTCFullYear();
