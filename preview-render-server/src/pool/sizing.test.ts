import { describe, expect, it } from 'vitest';
import {
  type CapEnvironment,
  FOOTPRINT,
  type Footprint,
  readMemoryCap,
  sizeSpares,
} from './sizing.ts';

const MB = 1024 * 1024;
const GB = 1024 * MB;
// base 100, live 300, spare 250: 0 spares need 400 MB, 1 needs 650, 2 need 900.
const SIZE: Footprint = { baseMB: 100, liveMB: 300, spareMB: 250 };

describe('sizeSpares', () => {
  it.each([
    [2, 900 * MB, 2],
    [2, 900 * MB - 1, 1],
    [2, 650 * MB, 1],
    [2, 650 * MB - 1, 0],
    [2, 400 * MB, 0],
    [1, 650 * MB, 1],
    [1, 649 * MB, 0],
    [0, 400 * MB, 0],
    [2, 64 * GB, 2],
  ] as const)(
    'asked for %i spares in %i bytes gives %i',
    (asked, cap, spares) => {
      expect(sizeSpares(asked, cap, SIZE).spares).toBe(spares);
    },
  );

  it('has no reason when the spares fit', () => {
    expect(sizeSpares(2, 900 * MB, SIZE)).toEqual({ spares: 2, reason: null });
    expect(sizeSpares(0, 1 * MB, SIZE).reason).toBeNull();
  });

  it('says why the spares were cut, with the figures', () => {
    expect(sizeSpares(2, 700 * MB, SIZE)).toEqual({
      spares: 1,
      reason:
        '2 spares need 900 MB with the node and one live worker, and the memory cap is 700 MB: running with 1',
    });
  });

  it('answers 0 with a reason when not even the live worker fits', () => {
    const sizing = sizeSpares(1, 300 * MB, SIZE);
    expect(sizing.spares).toBe(0);
    expect(sizing.reason).toContain('1 spares need 650 MB');
    expect(sizing.reason).toContain('cap is 300 MB');
  });

  it('rounds the needed memory up and the cap down', () => {
    const odd: Footprint = { baseMB: 10.2, liveMB: 10, spareMB: 10 };
    expect(sizeSpares(1, 25.9 * MB, odd).reason).toBe(
      '1 spares need 31 MB with the node and one live worker, and the memory cap is 25 MB: running with 0',
    );
  });

  it('holds the real figures in a sane order', () => {
    expect(FOOTPRINT.baseMB).toBeGreaterThan(0);
    expect(FOOTPRINT.liveMB).toBeGreaterThan(0);
    expect(FOOTPRINT.spareMB).toBeGreaterThan(0);
  });
});

function environment(
  platform: NodeJS.Platform,
  files: Record<string, string>,
  total = 8 * GB,
): CapEnvironment {
  return {
    platform,
    readFile: (file) => (Object.hasOwn(files, file) ? files[file] : undefined),
    totalMemory: () => total,
  };
}

describe('readMemoryCap', () => {
  it('reads the limit of the process cgroup, not the mount root', () => {
    const own = { '/proc/self/cgroup': '0::/kubepods/pod1/abc\n' };
    expect(
      readMemoryCap(
        environment('linux', {
          ...own,
          '/sys/fs/cgroup/memory.max': 'max',
          '/sys/fs/cgroup/kubepods/pod1/abc/memory.max': String(2 * GB),
        }),
      ),
    ).toEqual({ bytes: 2 * GB, source: 'cgroup v2' });
  });

  it('takes the lowest limit along the path to the mount root', () => {
    expect(
      readMemoryCap(
        environment('linux', {
          '/proc/self/cgroup': '0::/kubepods/pod1/abc\n',
          '/sys/fs/cgroup/kubepods/memory.max': String(1 * GB),
          '/sys/fs/cgroup/kubepods/pod1/abc/memory.max': String(3 * GB),
        }),
      ),
    ).toEqual({ bytes: 1 * GB, source: 'cgroup v2' });
  });

  it('reads the cgroup v1 limit of the process group', () => {
    expect(
      readMemoryCap(
        environment('linux', {
          '/proc/self/cgroup': '4:memory:/kubepods/pod1\n',
          '/sys/fs/cgroup/memory/kubepods/pod1/memory.limit_in_bytes': String(
            1 * GB,
          ),
        }),
      ),
    ).toEqual({ bytes: 1 * GB, source: 'cgroup v1' });
  });

  it('reads the cgroup v2 limit on Linux', () => {
    expect(
      readMemoryCap(
        environment('linux', { '/sys/fs/cgroup/memory.max': '2147483648\n' }),
      ),
    ).toEqual({ bytes: 2 * GB, source: 'cgroup v2' });
  });

  it('falls back to cgroup v1 when v2 says max or is absent', () => {
    const v1 = { '/sys/fs/cgroup/memory/memory.limit_in_bytes': '1073741824' };
    expect(
      readMemoryCap(
        environment('linux', { '/sys/fs/cgroup/memory.max': 'max\n', ...v1 }),
      ),
    ).toEqual({ bytes: 1 * GB, source: 'cgroup v1' });
    expect(readMemoryCap(environment('linux', v1))).toEqual({
      bytes: 1 * GB,
      source: 'cgroup v1',
    });
  });

  it('prefers v2 when both are set', () => {
    expect(
      readMemoryCap(
        environment('linux', {
          '/sys/fs/cgroup/memory.max': '3221225472',
          '/sys/fs/cgroup/memory/memory.limit_in_bytes': '1073741824',
        }),
      ).source,
    ).toBe('cgroup v2');
  });

  it.each([
    ['no files', {}],
    ['max', { '/sys/fs/cgroup/memory.max': 'max' }],
    ['a limit above the RAM', { '/sys/fs/cgroup/memory.max': String(64 * GB) }],
    [
      'a limit equal to the RAM',
      { '/sys/fs/cgroup/memory.max': String(8 * GB) },
    ],
    [
      'v1 unlimited',
      { '/sys/fs/cgroup/memory/memory.limit_in_bytes': '9223372036854771712' },
    ],
    ['text that is not a number', { '/sys/fs/cgroup/memory.max': '2GB' }],
    ['a negative number', { '/sys/fs/cgroup/memory.max': '-1' }],
    ['an empty file', { '/sys/fs/cgroup/memory.max': '' }],
  ])('uses the total RAM for %s', (_name, files) => {
    expect(readMemoryCap(environment('linux', files))).toEqual({
      bytes: 8 * GB,
      source: 'total RAM',
    });
  });

  it.each(['win32', 'darwin'] as const)(
    'does not read cgroup files on %s',
    (platform) => {
      const cap = readMemoryCap(
        environment(platform, { '/sys/fs/cgroup/memory.max': '1073741824' }),
      );
      expect(cap).toEqual({ bytes: 8 * GB, source: 'total RAM' });
    },
  );

  it('reads the real machine by default', () => {
    const cap = readMemoryCap();
    expect(cap.bytes).toBeGreaterThan(0);
    expect(['cgroup v2', 'cgroup v1', 'total RAM']).toContain(cap.source);
  });
});
