import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

const read = (name: string) => readFile(new URL(name, import.meta.url), 'utf8');

describe('editor.css', () => {
  it('keeps an element with the hidden attribute hidden, whatever display its class sets', async () => {
    const css = await read('editor.css');
    expect(css).toContain('.actions {\n  display: flex;');
    expect(css).toContain('[hidden] {\n  display: none !important;\n}');
  });

  it('is used by the rows that start hidden in index.html', async () => {
    const html = await read('index.html');
    expect(html).toContain('<div class="actions" data-slot="restore" hidden>');
    expect(html).toContain('<div class="actions" data-slot="conflict" hidden>');
  });
});
