// Worker entry. workerData: { out, root, cwd?, job? }. With `job`, renders it as soon as the module is
// loaded and exits ("fresh" use-once worker). Without it, posts `ready` and renders each `render`
// message ("spare" / "shared" worker); a `close` message ends it.
import { parentPort, workerData } from 'node:worker_threads';
import { startRenderer } from './render-core.mjs';

const t0 = performance.now();
const renderer = await startRenderer(workerData);
const loadMs = renderer.loadMs;

if (workerData.job) {
  const r = await renderer.render(workerData.job.path, workerData.job.envelope);
  parentPort.postMessage({ type: 'result', id: 0, loadMs, ...r });
  await renderer.close();
  process.exit(0);
} else {
  parentPort.postMessage({
    type: 'ready',
    loadMs,
    sinceStartMs: performance.now() - t0,
  });
  parentPort.on('message', async (m) => {
    if (m.type === 'render') {
      const r = await renderer.render(m.path, m.envelope);
      parentPort.postMessage({ type: 'result', id: m.id, ...r });
    } else if (m.type === 'warm') {
      const r = await renderer.warm();
      parentPort.postMessage({ type: 'warm', id: m.id, ...r });
    } else if (m.type === 'bytes') {
      const r = await renderer.fetchBytes(m.path);
      parentPort.postMessage({
        type: 'bytes',
        id: m.id,
        status: r.status,
        ctype: r.type,
        bytes: r.bytes,
      });
    } else if (m.type === 'close') {
      await renderer.close();
      process.exit(0);
    }
  });
}
