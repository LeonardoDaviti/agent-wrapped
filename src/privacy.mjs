// Shared text helpers. Readers call these so prompt text never leaves the reader.
import os from 'node:os';

const STOP = new Set(`a an the and or but if then else of to in on at for from by with without into onto over under up down out is are was were be been being am do does did done have has had i you he she it we they me my your our their this that these those there here what which who whom whose when where why how all any some no not only also just so very can could should would will shall may might must let lets please thanks thank yes ok okay now still again more most less much many few same other such than too as about after before while because until via per vs etc i'm it's don't can't won't let's that's there's you're we're they're i've you've we've i'll you'll im dont cant wont thats theres youre them well like want need make made get got use using used one two way thing things something see look know think good new really maybe sure right okay yeah file files code`.split(/\s+/));
const CRED = /(pass(word|wd|phrase)?|secret|token|api[-_]?key|apikey|bearer|private[-_]?key|ssh-rsa|sk-[a-z0-9]|ghp_|github_pat|aws_|otp|pin\b|credential|auth)/i;
const SWEARS = ['fuck', 'fucking', 'shit', 'wtf', 'damn', 'crap', 'bullshit', 'hell', 'stupid', 'idiot'];
const UNDO = /\b(revert|undo|put it back|roll ?back|you broke|restore (it|that|the)|go back to (the )?(previous|old))\b/i;
const local = () => [os.userInfo().username, os.hostname()].filter(Boolean).map(s => s.toLowerCase());

/** words of a prompt, safe to count: lowercase, no stopwords, no credentials, paths, urls, emails, user/host names, numbers */
export function tokens(text, extraBlock = []) {
  if (!text || CRED.test(text)) return [];
  const block = new Set([...local(), ...extraBlock.map(s => String(s).toLowerCase())]);
  return String(text).toLowerCase()
    .replace(/https?:\/\/\S+|\S+@\S+\.\S+|[~.]?\/[^\s]+|`[^`]*`/g, ' ')
    .split(/[^a-zÀ-ɏЀ-ӿႠ-ჿ']+/)
    .filter(w => w.length > 2 && w.length < 24 && !STOP.has(w) && !block.has(w) && !/^\d/.test(w));
}
/** 2–3 word phrases built from safe tokens (adjacent in the filtered stream) */
export function phrases(text, extraBlock) {
  const t = tokens(text, extraBlock), out = [];
  for (let i = 0; i < t.length - 1; i++) { out.push(t[i] + ' ' + t[i + 1]); if (i < t.length - 2) out.push(t.slice(i, i + 3).join(' ')); }
  return out;
}
export const words = text => (String(text || '').trim().match(/\S+/g) || []).length;
export const hasPlease = t => /\bplease\b|\bpls\b/i.test(t || '');
export const hasThanks = t => /\b(thanks|thank you|thx|ty)\b/i.test(t || '');
export const isCaps = t => { const l = (t || '').replace(/[^A-Za-z]/g, ''); return l.length >= 8 && l === l.toUpperCase(); };
export const swears = t => { const out = {}; const s = (t || '').toLowerCase(); for (const w of SWEARS) { const n = (s.match(new RegExp(`\\b${w}\\b`, 'g')) || []).length; if (n) out[w] = n; } return out; };
export const asksUndo = t => UNDO.test(t || '');
export const oneWord = t => { const w = String(t || '').trim().toLowerCase().replace(/[^a-z]/g, ''); return w && !/\s/.test(String(t).trim()) && w.length < 20 && !CRED.test(w) ? w : null; };

/** bounded top-N counter, so readers never grow unbounded maps */
export class Top {
  constructor(n = 200) { this.n = n; this.m = new Map(); }
  add(k, by = 1) { if (k) this.m.set(k, (this.m.get(k) || 0) + by); if (this.m.size > this.n * 20) this.trim(this.n * 5); }
  trim(n) { this.m = new Map([...this.m].sort((a, b) => b[1] - a[1]).slice(0, n)); }
  toJSON() { this.trim(this.n); return Object.fromEntries(this.m); }
}
