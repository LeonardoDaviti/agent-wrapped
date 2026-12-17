// The slide engine shared by Leaderboard Wrapped and Repo Wrapped: full-height snap slides in the brand look that each
// play once when they scroll in (CSS transitions + a one-shot count-up; no idle loops, reduced motion respected).
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const big = n => n >= 1e12 ? (n / 1e12).toFixed(2) + 'T' : n >= 1e9 ? (n / 1e9).toFixed(1) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e4 ? (n / 1e3).toFixed(1) + 'K' : Math.round(n).toLocaleString('en-US');
export const av = (login, s = 96) => `<span class="av" style="width:${s}px;height:${s}px"><img src="https://github.com/${encodeURIComponent(login)}.png?size=${s * 2}" alt="" width="${s}" height="${s}" loading="lazy" onerror="this.remove()"><i>${esc(String(login)[0].toUpperCase())}</i></span>`;
export const count = (n, fmt = 'big') => `<span class="cnt" data-n="${n}" data-f="${fmt}">${fmt === 'big' ? big(n) : Math.round(n).toLocaleString('en-US')}</span>`;
export const name = login => `<h2 class="nm" style="--len:${Math.max(8, String(login).length + 1)}">@${esc(login)}</h2>`;

// ---- the share slide: one card, four post sizes, exported as PNG in the browser
// (DOM → SVG foreignObject → canvas, fonts and avatars inlined as data URLs so the canvas stays exportable)
export const FORMATS = { story: [1080, 1920, 'Story', 'Instagram · TikTok'], portrait: [1080, 1350, 'Portrait', 'Instagram · LinkedIn'], square: [1080, 1080, 'Square', 'Feed'], wide: [1600, 900, 'Wide', 'X · LinkedIn'] };
export const avatar = login => `<img class="ava" src="https://avatars.githubusercontent.com/${encodeURIComponent(login)}?s=200" alt="" crossorigin="anonymous" onerror="this.remove()">`;
/** card(format-agnostic HTML; CSS adapts by .f-<format>), cardCss scoped to .card, caption + url for the post */
export function shareSlide({ kind, title, card, cardCss, caption, url, file, mine = '' }) {
  return `<section class="s share" data-kind="${kind}"><p class="k">${esc(title)}</p>
<div class="fmts">${Object.entries(FORMATS).map(([k, [w, h, l, sub]], i) => `<button data-f="${k}"${i ? '' : ' aria-pressed="true"'}><b>${l}</b><span>${sub}</span></button>`).join('')}</div>
<div class="stage"><div class="card ${kind} f-story" style="width:1080px;height:1920px">${card}</div></div>
<div class="acts sh"><button class="btn" data-act="save">Download PNG</button><button class="btn alt" data-act="share">Share…</button><button class="btn alt" data-act="x">Post on X</button><button class="btn alt" data-act="in">LinkedIn</button><button class="btn alt" data-act="copy">Copy caption</button></div>
<p class="k toast" aria-live="polite"></p>
<style class="cardcss">${cardCss}</style><script type="application/json" class="shdata">${JSON.stringify({ caption, url, file, mine }).replace(/</g, '\\u003c')}</script></section>`;
}

/** sections (HTML strings) → the whole page. extraCss: the page's own slide styles */
export function slidesPage({ title, description, canonical, image = '', sections, extraCss = '' }) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${canonical}"><meta property="og:title" content="${esc(title)}">${image ? `<meta property="og:image" content="${image}">` : ''}<meta name="twitter:card" content="summary_large_image"><meta name="theme-color" content="#0b0b0b">
<style>
@font-face{font-family:'Mona Sans';src:url(fonts/mona-sans-900-normal.woff2) format('woff2');font-weight:900;font-display:swap}
@font-face{font-family:'Mona Sans';src:url(fonts/mona-sans-700-normal.woff2) format('woff2');font-weight:700;font-display:swap}
@font-face{font-family:'Commit Mono';src:url(fonts/commit-mono-700-normal.woff2) format('woff2');font-weight:700;font-display:swap}
@font-face{font-family:'Commit Mono';src:url(fonts/commit-mono-400-normal.woff2) format('woff2');font-weight:400;font-display:swap}
*{box-sizing:border-box}html{scroll-snap-type:y mandatory;background:#0b0b0b}body{margin:0;color:#f3f0e8;font:18px/1.4 'Mona Sans',Inter,system-ui,sans-serif}
.s{min-height:100svh;scroll-snap-align:start;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:64px 24px;gap:14px;position:relative;overflow:hidden}
.s:nth-child(6n+1){background:radial-gradient(60% 50% at 100% 0%,#2f3bff30,transparent),radial-gradient(50% 40% at 0% 100%,#ff4fb422,transparent)}
.s:nth-child(6n+2){background:radial-gradient(70% 60% at 50% 110%,#d6ff3d1f,transparent)}
.s:nth-child(6n+3){background:radial-gradient(60% 60% at 50% 30%,#ff4fb426,transparent)}
.s:nth-child(6n+4){background:radial-gradient(60% 50% at 0% 0%,#c9b8ff22,transparent)}
.s:nth-child(6n+5){background:radial-gradient(60% 50% at 100% 100%,#ff6a1f22,transparent)}
.s:nth-child(6n){background:radial-gradient(60% 50% at 50% 0%,#35e06a1c,transparent)}
.k{font:700 13px/1 'Commit Mono',ui-monospace,monospace;letter-spacing:.16em;text-transform:uppercase;color:#8f8c84;margin:0}
h1{font:900 clamp(72px,16vw,180px)/.84 'Mona Sans',sans-serif;letter-spacing:-.05em;text-transform:uppercase;margin:8px 0}h1 em{font-style:normal;color:#d6ff3d}
h2{font:900 clamp(40px,8vw,84px)/.9 'Mona Sans',sans-serif;letter-spacing:-.045em;text-transform:uppercase;margin:4px 0;max-width:14ch;overflow-wrap:anywhere}
.huge{font:900 clamp(84px,20vw,220px)/.85 'Mona Sans',sans-serif;letter-spacing:-.055em;margin:0;color:#d6ff3d}.huge.sm{font-size:clamp(64px,13vw,140px)}
.lead{max-width:30ch;color:#cfcac0;margin:6px 0 0;font-size:clamp(18px,2.4vw,22px)}
.stripe{display:flex;width:160px;height:6px;border-radius:3px;overflow:hidden}.stripe i{flex:1}.stripe i:nth-child(1){background:#d6ff3d}.stripe i:nth-child(2){background:#ff4fb4}.stripe i:nth-child(3){background:#c9b8ff}.stripe i:nth-child(4){background:#ff6a1f}.stripe i:nth-child(5){background:#2f3bff}.stripe i:nth-child(6){background:#35e06a}
.hint{position:absolute;bottom:28px}
.av{position:relative;display:inline-grid;place-items:center;border-radius:28%;overflow:hidden;background:#1b1b1b;flex:none}.av img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.av i{font:900 28px/1 'Mona Sans';font-style:normal;color:#d6ff3d}
.crown .av{box-shadow:0 0 0 4px #d6ff3d,0 30px 80px -20px #d6ff3d66}
.pod{display:flex;align-items:flex-end;gap:14px;margin-top:20px}.pd{display:flex;flex-direction:column;align-items:center;gap:8px;width:min(28vw,180px)}
.pd b{font:700 15px/1.1 'Mona Sans';max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.pd span{font:700 13px/1 'Commit Mono',monospace;color:#8f8c84}
.step{width:100%;border-radius:16px 16px 0 0;background:#1b1b1b;box-shadow:inset 0 0 0 1px #f3f0e81f;display:grid;place-items:start center;padding-top:14px;transform-origin:bottom}
.step em{font:900 44px/1 'Mona Sans';font-style:normal;color:#8f8c84}.p1 .step{height:200px;background:#d6ff3d}.p1 .step em{color:#0b0b0b}.p2 .step{height:140px}.p3 .step{height:100px}
.vs{display:flex;align-items:center;gap:18px;margin:8px 0}.gap{font:700 16px/1 'Commit Mono',monospace;color:#ff4fb4;padding:10px 14px;border-radius:999px;box-shadow:inset 0 0 0 1px #ff4fb466}
.bars{width:min(640px,100%);display:flex;flex-direction:column;gap:12px;margin-top:14px;text-align:left}
.bar{display:grid;grid-template-columns:32px 120px 1fr auto;gap:12px;align-items:center;font-size:15px}.bar b{font-weight:700}.bar>span:last-child{min-width:132px;text-align:right;font:700 12px/1 'Commit Mono',monospace;color:#8f8c84;white-space:nowrap}
.bar i{height:14px;border-radius:7px;background:#1b1b1b;position:relative;overflow:hidden}.bar i::after{content:'';position:absolute;inset:0 auto 0 0;width:var(--w);background:var(--c);border-radius:7px;transform-origin:left}
.lg{width:32px;height:32px;border-radius:9px;background:#1b1b1b;display:grid;place-items:center}.lg svg{width:20px;height:20px}
.sea{display:flex;flex-wrap:wrap;justify-content:center;gap:12px;margin-top:14px;max-width:760px}
.se{display:flex;flex-direction:column;align-items:center;gap:8px;padding:16px;border-radius:20px;background:#141414;box-shadow:inset 0 0 0 1px #f3f0e81f;width:150px}
.se b{font:700 14px/1.1 'Mona Sans';max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.se>span:last-child{font:700 13px/1 'Commit Mono',monospace;color:#d6ff3d}.se.live{box-shadow:inset 0 0 0 2px #d6ff3d}.se.live .k{color:#d6ff3d}
.cls{color:#ff4fb4}.nm{max-width:none;white-space:nowrap;font-size:min(clamp(40px,8vw,84px),calc(150vw / var(--len)))}
code{font:700 clamp(16px,2.4vw,22px)/1 'Commit Mono',monospace;padding:18px 22px;border-radius:16px;box-shadow:inset 0 0 0 2px #8a8a8a;margin-top:10px}
.acts{display:flex;gap:10px;flex-wrap:wrap;justify-content:center;margin-top:12px}
.btn{display:inline-flex;align-items:center;padding:14px 18px;border-radius:999px;background:#d6ff3d;color:#0b0b0b;text-decoration:none;font:700 15px/1 'Mona Sans';transition:transform .16s cubic-bezier(.23,1,.32,1)}.btn:active{transform:scale(.97)}.btn.alt{background:#1b1b1b;color:#f3f0e8;box-shadow:inset 0 0 0 1px #f3f0e81f}
/* entrances: each slide plays once when it arrives */
.s>*{opacity:0;transform:translateY(26px);transition:opacity .7s cubic-bezier(.23,1,.32,1),transform .9s cubic-bezier(.23,1,.32,1)}
.s.on>*{opacity:1;transform:none}.s.on>*:nth-child(2){transition-delay:.08s}.s.on>*:nth-child(3){transition-delay:.16s}.s.on>*:nth-child(4){transition-delay:.24s}.s.on>*:nth-child(5){transition-delay:.32s}.s.on>*:nth-child(6){transition-delay:.4s}
.crown{transform:scale(.6)!important;transition:transform 1s cubic-bezier(.34,1.56,.64,1),opacity .5s!important}.s.on .crown{transform:none!important}
.pd{opacity:0;transform:translateY(40px);transition:opacity .6s,transform .8s cubic-bezier(.34,1.3,.64,1);transition-delay:calc(var(--d) * .14s + .2s)}.s.on .pd{opacity:1;transform:none}
.step{transform:scaleY(0);transition:transform .9s cubic-bezier(.23,1,.32,1);transition-delay:calc(var(--d) * .14s + .3s)}.s.on .step{transform:none}
.bar i::after{transform:scaleX(0);transition:transform 1.1s cubic-bezier(.23,1,.32,1);transition-delay:calc(var(--d) * .1s + .3s)}.s.on .bar i::after{transform:none}
.se{opacity:0;transform:scale(.9);transition:opacity .5s,transform .7s cubic-bezier(.34,1.4,.64,1);transition-delay:calc(var(--d) * .08s + .25s)}.s.on .se{opacity:1;transform:none}
.vs .gap{transform:scale(0);transition:transform .7s cubic-bezier(.34,1.56,.64,1) .45s}.s.on .vs .gap{transform:none}
@media (prefers-reduced-motion:reduce){.s>*,.pd,.step,.bar i::after,.se,.vs .gap,.crown{transition:none!important;opacity:1!important;transform:none!important}}
@media (max-width:560px){.bar{grid-template-columns:28px 1fr auto}.bar b{display:none}.pod{gap:8px}.se{width:46%}}
${extraCss}${SHARE_CSS}
</style></head><body>
${sections.join('\n')}
<script>
const fmt=(n,f)=>f==='int'?Math.round(n).toLocaleString('en-US'):n>=1e12?(n/1e12).toFixed(2)+'T':n>=1e9?(n/1e9).toFixed(1)+'B':n>=1e6?(n/1e6).toFixed(1)+'M':n>=1e4?(n/1e3).toFixed(1)+'K':Math.round(n).toLocaleString('en-US');
const still=matchMedia('(prefers-reduced-motion: reduce)').matches;
const run=el=>{el.style.display='inline-block';el.style.minWidth=el.offsetWidth+'px';const n=+el.dataset.n,f=el.dataset.f,t0=performance.now(),D=1400;const step=t=>{const k=Math.min(1,(t-t0)/D),e=1-Math.pow(1-k,4);el.textContent=fmt(n*e,f);if(k<1)requestAnimationFrame(step)};requestAnimationFrame(step)};
const io=new IntersectionObserver(es=>es.forEach(e=>{if(!e.isIntersecting)return;e.target.classList.add('on');io.unobserve(e.target);if(!still)e.target.querySelectorAll('.cnt').forEach(run)}),{threshold:.35});
document.querySelectorAll('.s').forEach(s=>io.observe(s));
${SHARE_JS}</script></body></html>`;
}

const SHARE_CSS = `
.share{gap:18px}.share[hidden]{display:none}
.fmts{display:flex;gap:8px;flex-wrap:wrap;justify-content:center}
.fmts button{display:flex;flex-direction:column;gap:4px;align-items:flex-start;padding:10px 14px;border-radius:14px;border:0;background:#1b1b1b;color:#f3f0e8;box-shadow:inset 0 0 0 1px #f3f0e81f;cursor:pointer;font:700 14px/1 'Mona Sans';transition:transform .16s cubic-bezier(.23,1,.32,1),background-color .2s}
.fmts button span{font:700 10px/1 'Commit Mono',monospace;letter-spacing:.1em;text-transform:uppercase;color:#8f8c84}
.fmts button[aria-pressed=true]{background:#f3f0e8;color:#0b0b0b}.fmts button[aria-pressed=true] span{color:#555}.fmts button:active{transform:scale(.97)}
.stage{position:relative;width:var(--sw);height:var(--sh);transition:width .5s cubic-bezier(.23,1,.32,1),height .5s cubic-bezier(.23,1,.32,1)}
.stage .card{position:absolute;left:0;top:0;transform-origin:0 0;transform:scale(var(--sc));border-radius:calc(28px / var(--sc));overflow:hidden;box-shadow:0 40px 120px -30px #000}
.share .acts .btn{border:0;cursor:pointer}.toast{min-height:14px;color:#d6ff3d}
`;
const SHARE_JS = `
for (const sec of document.querySelectorAll('.share')) {
  // ?u=<login> (or #<login>) marks that player on the card and makes the caption theirs
  const F = ${JSON.stringify(Object.fromEntries(Object.entries({ story: [1080, 1920], portrait: [1080, 1350], square: [1080, 1080], wide: [1600, 900] })))};
  const D = JSON.parse(sec.querySelector('.shdata').textContent), card = sec.querySelector('.card'), stage = sec.querySelector('.stage'), toast = sec.querySelector('.toast');
  let f = 'story';
  const who = (new URLSearchParams(location.search).get('u') || location.hash.slice(1)).toLowerCase().replace(/^@/, '');
  const row = who && card.querySelector('[data-login="' + CSS.escape(who) + '"]');
  if (row) { row.classList.add('me'); if (D.mine) D.caption = D.mine.replace('{rank}', row.dataset.rank).replace('{tokens}', row.dataset.tokens); }
  const fit = () => { const [w, h] = F[f], k = Math.min(innerWidth * .86 / w, innerHeight * .56 / h); stage.style.setProperty('--sw', w * k + 'px'); stage.style.setProperty('--sh', h * k + 'px'); stage.style.setProperty('--sc', k); };
  const set = k => { f = k; card.className = card.className.replace(/f-\\w+/, 'f-' + k); card.style.width = F[k][0] + 'px'; card.style.height = F[k][1] + 'px'; sec.querySelectorAll('.fmts button').forEach(b => b.setAttribute('aria-pressed', b.dataset.f === k)); fit(); };
  sec.querySelectorAll('.fmts button').forEach(b => b.onclick = () => set(b.dataset.f));
  addEventListener('resize', fit); fit();
  const say = t => { toast.textContent = t; };
  const dataURL = async u => { const r = await fetch(u, { mode: 'cors' }); if (!r.ok) throw new Error(u); const b = await r.blob(); return new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(b); }); };
  const FONTS = [['Mona Sans', 'fonts/mona-sans-900-normal.woff2', 900], ['Mona Sans', 'fonts/mona-sans-700-normal.woff2', 700], ['Commit Mono', 'fonts/commit-mono-700-normal.woff2', 700], ['Commit Mono', 'fonts/commit-mono-400-normal.woff2', 400]];
  let fontCss = null;
  const png = async () => {
    fontCss ||= (await Promise.all(FONTS.map(async ([n, u, w]) => "@font-face{font-family:'" + n + "';src:url(" + await dataURL(u) + ") format('woff2');font-weight:" + w + "}"))).join('');
    const [w, h] = F[f], c = card.cloneNode(true);
    c.style.transform = 'none'; c.style.borderRadius = '0'; c.style.boxShadow = 'none'; c.style.position = 'relative';
    for (const im of c.querySelectorAll('img')) { try { im.src = await dataURL(im.src); im.removeAttribute('crossorigin'); } catch { im.remove(); } }
    const css = sec.querySelector('.cardcss').textContent;
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml"><style>' + fontCss + css + '</style>' + new XMLSerializer().serializeToString(c) + '</div></foreignObject></svg>';
    const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); await img.decode();
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h; cv.getContext('2d').drawImage(img, 0, 0, w, h);
    return new Promise((res, rej) => cv.toBlob(b => b ? res(b) : rej(new Error('export failed')), 'image/png'));
  };
  const name = () => D.file + '-' + f + '.png';
  const save = async () => { say('Rendering…'); const b = await png(); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name(); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); return b; };
  const copy = async () => { try { await navigator.clipboard.writeText(D.caption + ' ' + D.url); return true; } catch { return false; } };
  const act = {
    save: async () => { await save(); say((await copy()) ? 'Saved · caption copied' : 'Saved'); },
    share: async () => { const b = await png(); const file = new File([b], name(), { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], text: D.caption + ' ' + D.url }); say('Shared'); } catch (e) { if (e.name !== 'AbortError') say('Could not share'); } }
      else { await save(); say('Saved: this browser cannot share files'); } },
    x: async () => { if (f !== 'wide') set('wide'); await save(); open('https://x.com/intent/post?text=' + encodeURIComponent(D.caption) + '&url=' + encodeURIComponent(D.url), '_blank', 'noopener'); say('Image saved · attach it to the post'); },
    in: async () => { if (f !== 'wide' && f !== 'portrait') set('portrait'); await save(); await copy(); open('https://www.linkedin.com/sharing/share-offsite/?url=' + encodeURIComponent(D.url), '_blank', 'noopener'); say('Image saved · caption copied'); },
    copy: async () => say((await copy()) ? 'Caption copied' : D.caption),
  };
  (window.__awShare ||= {})[sec.dataset.kind] = { set, png };   // for tests and the console
  sec.querySelectorAll('[data-act]').forEach(b => b.onclick = () => act[b.dataset.act]().catch(e => (console.error(e), say('Export failed: ' + e.message))));
}
`;
