// Render the link-preview images (1200×630) from their HTML: site/og-leaderboard.html → site/og-leaderboard.png.
// Dev tool, run locally after `node src/site.mjs` (needs a Chromium: $CHROME or Playwright's headless shell).
// node scripts/og.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pw = path.join(os.homedir(), '.cache', 'ms-playwright');
const shell = () => { try { const d = fs.readdirSync(pw).filter(n => n.startsWith('chromium_headless_shell-')).sort().pop(); return d && path.join(pw, d, 'chrome-headless-shell-linux64', 'chrome-headless-shell'); } catch { return null; } };
const CHROME = process.env.CHROME || shell();
if (!CHROME || !fs.existsSync(CHROME)) { console.error('No Chromium found: set CHROME=/path/to/chrome'); process.exit(1); }

for (const name of ['og-leaderboard']) {
  const html = path.join(ROOT, 'site', name + '.html'), png = path.join(ROOT, 'site', name + '.png');
  // OG_SCALE=2 → 2400×1260: sharp on retina feeds (LinkedIn, X and Slack scale it down to their 1.91:1 card)
  execFileSync(CHROME, ['--headless', '--disable-gpu', '--hide-scrollbars', '--window-size=1200,630', '--virtual-time-budget=8000', `--force-device-scale-factor=${process.env.OG_SCALE || 2}`,
    `--screenshot=${png}`, pathToFileURL(html).href], { stdio: 'ignore' });
  console.log(png, fs.statSync(png).size, 'bytes');
}
