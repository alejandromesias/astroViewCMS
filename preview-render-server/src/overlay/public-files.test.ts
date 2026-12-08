import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { publicFileExistsIn } from './public-files.ts';

/** A client folder with one image, one folder, and a file outside it. Each test makes its own. */
function clientFolder(): { root: string; cleanup: () => void } {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'public-files-'));
  const root = path.join(base, 'client');
  fs.mkdirSync(path.join(root, 'images', 'folder'), { recursive: true });
  fs.writeFileSync(path.join(root, 'images', 'ok.png'), 'png');
  fs.writeFileSync(path.join(base, 'secret.txt'), 'outside');
  return {
    root,
    cleanup: () => fs.rmSync(base, { recursive: true, force: true }),
  };
}

describe('publicFileExistsIn (3.5d)', () => {
  it('is true for a file under the folder, named by a site path', () => {
    const { root, cleanup } = clientFolder();
    try {
      expect(publicFileExistsIn(root, '/images/ok.png')).toBe(true);
    } finally {
      cleanup();
    }
  });

  it('is false for a missing file, a folder, and a value that is not a site path', () => {
    const { root, cleanup } = clientFolder();
    try {
      expect(publicFileExistsIn(root, '/images/missing.png')).toBe(false);
      expect(publicFileExistsIn(root, '/images/folder')).toBe(false);
      expect(publicFileExistsIn(root, 'images/ok.png')).toBe(false);
    } finally {
      cleanup();
    }
  });

  it('is false for a path that leaves the folder after normalising, even when the file exists', () => {
    const { root, cleanup } = clientFolder();
    try {
      expect(publicFileExistsIn(root, '/images/../../secret.txt')).toBe(false);
      expect(publicFileExistsIn(root, '/../secret.txt')).toBe(false);
    } finally {
      cleanup();
    }
  });
});
