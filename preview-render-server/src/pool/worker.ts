// The entry of a render worker, a child process. The pool starts it with `child_process.fork` and the build folder as its
// one argument (worker-host.ts); everything it does is in worker-core.ts, so the tests run that in-process.
import { serveOverIpc } from './worker-core.ts';

const outDir = process.argv[2];
if (outDir === undefined || process.send === undefined) {
  throw new Error(
    'worker.ts runs only as a forked child, with the build folder as its argument',
  );
}
await serveOverIpc(process, outDir);
