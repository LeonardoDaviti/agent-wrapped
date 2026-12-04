import { parentPort, workerData } from 'node:worker_threads';
const mod = await import(workerData.moduleUrl);
parentPort.on('message', async file => {
  let r = null;
  try { r = await mod[workerData.fn](file, workerData.ctx); } catch { r = null; }
  parentPort.postMessage(r);
});
