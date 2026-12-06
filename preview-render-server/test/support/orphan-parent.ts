// A stand-in for the preview node, for the orphan test: starts a render pool over the build in argv[2], warms it, prints the
// process ids of the node and its children as one JSON line, and then lives until it is killed.
import { createRenderPool, type WorkerHandle } from '../../src/pool/pool.ts';
import { childFactory } from '../../src/pool/worker-host.ts';

const outDir = process.argv[2];
if (outDir === undefined)
  throw new Error('usage: orphan-parent.ts <build folder>');
const handles: WorkerHandle[] = [];
const make = childFactory(outDir);
const pool = createRenderPool({
  mode: 'fresh',
  spares: 2,
  createWorker: () => {
    const handle = make();
    handles.push(handle);
    return handle;
  },
});
await pool.warm();
// Wait until both spares have started, so there are children to leave behind.
while (handles.filter((handle) => handle.pid !== undefined).length < 2) {
  await new Promise((resolve) => setTimeout(resolve, 50));
}
console.log(
  JSON.stringify({
    parent: process.pid,
    children: handles.map((handle) => handle.pid),
  }),
);
setInterval(() => undefined, 1000);
