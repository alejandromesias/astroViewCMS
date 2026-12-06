import type { ReadonlySignal } from '@preact/signals';

/** The editor's root view. The preview and the field tree arrive in later tasks (3.3a, 3.5b). */
export function App({
  siteName,
}: {
  readonly siteName: ReadonlySignal<string>;
}) {
  return (
    <main>
      <h1>Editor</h1>
      <p data-testid="site-name">{siteName}</p>
    </main>
  );
}
