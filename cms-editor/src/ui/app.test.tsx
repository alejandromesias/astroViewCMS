// @vitest-environment happy-dom
import { signal } from '@preact/signals';
import { render } from 'preact';
import { describe, expect, it } from 'vitest';
import { App } from './app.tsx';

describe('App', () => {
  it('renders the title and the site name, and follows the signal', async () => {
    const siteName = signal('Acme');
    const root = document.createElement('div');
    render(<App siteName={siteName} />, root);
    expect(root.querySelector('h1')?.textContent).toBe('Editor');
    expect(root.querySelector('[data-testid="site-name"]')?.textContent).toBe(
      'Acme',
    );
    siteName.value = 'Beta';
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(root.querySelector('[data-testid="site-name"]')?.textContent).toBe(
      'Beta',
    );
  });
});
