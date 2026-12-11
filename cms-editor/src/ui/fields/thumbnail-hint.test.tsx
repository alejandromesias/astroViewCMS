// @vitest-environment happy-dom

import { render } from 'preact';
import { describe, expect, it } from 'vitest';
import { useThumbnailHint } from './thumbnail-hint.ts';

/** A probe that shows the hint state of its address, and fails its image when the test says. */
function Probe({ thumbnail }: { readonly thumbnail: string | undefined }) {
  const hint = useThumbnailHint(thumbnail);
  return (
    <div>
      <img
        class="thumbnail"
        src={thumbnail}
        alt=""
        onError={hint.onError}
        data-missing={hint.missing ? 'true' : undefined}
      />
    </div>
  );
}

/** Renders the probe into a detached element. */
function mount(thumbnail: string | undefined): HTMLElement {
  const root = document.createElement('div');
  render(<Probe thumbnail={thumbnail} />, root);
  return root;
}

/** Reports a load failure of the probe's image, as the browser does. */
function fail(root: HTMLElement): void {
  root.querySelector('img')?.dispatchEvent(new Event('error'));
}

/** Whether the probe shows the hint. */
function missingOf(root: HTMLElement): string | null {
  return root.querySelector('img')?.getAttribute('data-missing') ?? null;
}

/** Lets Preact render what the last event or change put on the page. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('useThumbnailHint: the missing-file hint of a thumbnail (WORKPLAN 3.5i)', () => {
  it('shows no hint before the image fails', () => {
    const root = mount('http://preview.localhost:4401/images/a.png');
    expect(missingOf(root)).toBeNull();
  });

  it('shows the hint after the current address fails', async () => {
    const root = mount('http://preview.localhost:4401/images/missing.png');
    fail(root);
    await settled();
    expect(missingOf(root)).toBe('true');
  });

  it('clears the hint when the value changes, and keeps the old failure from showing it', async () => {
    const root = mount('http://preview.localhost:4401/images/missing.png');
    fail(root);
    await settled();
    expect(missingOf(root)).toBe('true');

    render(
      <Probe thumbnail="http://preview.localhost:4401/images/a.png" />,
      root,
    );
    await settled();
    expect(missingOf(root)).toBeNull();
  });

  it('shows no hint for an empty value, even after an error', async () => {
    const root = mount(undefined);
    fail(root);
    await settled();
    expect(missingOf(root)).toBeNull();
  });
});
