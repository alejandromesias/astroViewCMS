// A fake child process for the tests of the child handle: it records what the handle sends and kills, and the test makes it
// emit the messages, errors and exits the real one can produce.
import { EventEmitter } from 'node:events';
import type { ChildLike } from '../../src/pool/worker-host.ts';

export class FakeChild extends EventEmitter {
  pid: number | undefined = 4242;
  readonly sent: Array<Record<string, unknown>> = [];
  readonly kills: string[] = [];
  /** An error the next sends report to their callback. */
  sendError: Error | undefined;
  /** Whether a kill ends the process (emits `exit` with the signal), as it does for real. */
  exitsOnKill = true;

  send(message: Record<string, unknown>, callback?: (e: Error | null) => void) {
    this.sent.push(message);
    callback?.(this.sendError ?? null);
    return true;
  }

  kill(signal: string): boolean {
    this.kills.push(signal);
    if (this.exitsOnKill) this.emit('exit', null, signal);
    return true;
  }

  asChild(): ChildLike {
    return this as unknown as ChildLike;
  }
}
