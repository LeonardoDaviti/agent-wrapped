// Parallel per-file work on worker_threads (built in; no dependencies).
// Each job: import(moduleUrl)[fn](file, ctx) → plain object, merged by onResult on the main thread.
import os from 'node:os';

export function threadCount(n) {
  const cpus = (os.availableParallelism ? os.availableParallelism() : os.cpus().length) || 1;
  return Math.max(1, Math.min(n ?? cpus - 1, 8, cpus));
}

/** files: [{path,size}] · onResult(result, file) called in completion order */
export async function mapFiles(moduleUrl, fn, files, ctx, onResult, { threads, onProgress } = {}) {
  const jobs = [...files].sort((a, b) => b.size - a.size); // largest first, for balance
  let done = 0; const total = jobs.length;
  const tick = () => { done++; if (onProgress && (done % 200 === 0 || done === total)) onProgress(`${done}/${total} files`); };
  const n = Math.min(threadCount(threads), jobs.length);
  let Worker = null;
  if (n > 1) { try { ({ Worker } = await import('node:worker_threads')); } catch { Worker = null; } }
  if (!Worker) { // inline fallback
    const mod = await import(moduleUrl);
    for (const f of jobs) { let r; try { r = await mod[fn](f.path, ctx); } catch { r = null; } if (r) onResult(r, f); tick(); }
    return;
  }
  let next = 0;
  await Promise.all(Array.from({ length: n }, () => new Promise((resolve, reject) => {
    const w = new Worker(new URL('./_worker.mjs', import.meta.url), { workerData: { moduleUrl, fn, ctx } });
    let cur = null;
    const feed = () => { if (next >= jobs.length) { w.terminate(); resolve(); return; } cur = jobs[next++]; w.postMessage(cur.path); };
    w.on('message', r => { if (r) { try { onResult(r, cur); } catch (e) { w.terminate(); reject(e); return; } } tick(); feed(); });
    w.on('error', e => { w.terminate(); reject(e); });
    feed();
  })));
}
