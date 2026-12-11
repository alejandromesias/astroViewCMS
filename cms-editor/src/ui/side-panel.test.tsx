// @vitest-environment happy-dom
import { render } from 'preact';
import { describe, expect, it, vi } from 'vitest';
import { en } from '../strings/en.ts';
import { SidePanel, sidePanelDocuments } from './side-panel.tsx';

describe('sidePanelDocuments', () => {
  it('lists a dirty document the failed render did not read', () => {
    expect(sidePanelDocuments([], ['landing/product'])).toStrictEqual([
      'landing/product',
    ]);
  });

  it('keeps the render order and appends each unread dirty document once', () => {
    expect(
      sidePanelDocuments(['blog/a', 'blog/b'], ['blog/b', 'blog/c', 'blog/c']),
    ).toStrictEqual(['blog/a', 'blog/b', 'blog/c']);
  });

  it('lists no document twice when the render read the dirty one', () => {
    expect(sidePanelDocuments(['blog/a'], ['blog/a'])).toStrictEqual([
      'blog/a',
    ]);
  });
});

describe('SidePanel', () => {
  it('says the page reads no documents when the render read none', () => {
    const root = document.createElement('div');
    render(<SidePanel documents={[]} strings={en} onOpen={vi.fn()} />, root);
    expect(root.querySelector('h2')?.textContent).toBe(
      'Documents on this page',
    );
    expect(root.querySelector('ul')).toBeNull();
    expect(root.querySelector('p')?.textContent).toBe(
      'This page reads no documents.',
    );
  });

  it('lists each document key of the page, in the order it was read', () => {
    const root = document.createElement('div');
    render(
      <SidePanel
        documents={['authors/ana', 'blog/blog-1']}
        strings={en}
        onOpen={vi.fn()}
      />,
      root,
    );
    const items = [...root.querySelectorAll('li')];
    expect(items.map((item) => item.textContent)).toStrictEqual([
      'authors/ana',
      'blog/blog-1',
    ]);
    expect(items.map((item) => item.dataset.key)).toStrictEqual([
      'authors/ana',
      'blog/blog-1',
    ]);
    expect(root.querySelector('p')).toBeNull();
  });

  it('calls onOpen with the key of the document whose button is pressed', () => {
    const root = document.createElement('div');
    const onOpen = vi.fn();
    render(
      <SidePanel
        documents={['authors/ana', 'blog/blog-1']}
        strings={en}
        onOpen={onOpen}
      />,
      root,
    );
    const buttons = root.querySelectorAll('li button');
    expect(buttons).toHaveLength(2);
    (buttons[1] as HTMLButtonElement).click();
    expect(onOpen).toHaveBeenCalledExactlyOnceWith('blog/blog-1');
  });

  it('shows a discard control on a dirty document that the render did not read', () => {
    const root = document.createElement('div');
    const onDiscardDraft = vi.fn();
    render(
      <SidePanel
        documents={['blog/a']}
        dirtyDocuments={['blog/b']}
        strings={en}
        onOpen={vi.fn()}
        onDiscardDraft={onDiscardDraft}
      />,
      root,
    );
    const items = [...root.querySelectorAll('li')];
    expect(items.map((item) => item.dataset.key)).toStrictEqual([
      'blog/a',
      'blog/b',
    ]);
    const discard = items[1]?.querySelector('button:last-child');
    expect(discard?.textContent).toBe(en.discardDraft);
    (discard as HTMLButtonElement).click();
    expect(onDiscardDraft).toHaveBeenCalledExactlyOnceWith('blog/b');
    expect(items[0]?.querySelectorAll('button')).toHaveLength(1);
  });
});
