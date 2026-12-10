// @vitest-environment happy-dom
// The image uploads of the form, when the document or the row they were started for changes before they complete (WORKPLAN 3.4d
// review). An upload that completes late must not write into the document or the row that is open then.
import type { MediaBody } from 'cms-contract';
import { render } from 'preact';
import { describe, expect, it } from 'vitest';
import type { ApiResult, FetchLike } from '../api/api.ts';
import {
  createDocumentSession,
  type DocumentSession,
} from '../model/document-session.ts';
import { createDraftStore, type DraftStore } from '../model/draft-store.ts';
import { en } from '../strings/en.ts';
import { DocumentForm } from './document-form.tsx';
import type { FieldServices } from './fields/field-props.ts';

const MEDIA_URL = 'http://cms.localhost:4400/media/staging/abc.png';
const MEDIA: MediaBody = {
  id: 'abc',
  url: MEDIA_URL,
  width: 1,
  height: 1,
  format: 'png',
};

const GALLERY_SCHEMA = {
  type: 'object',
  properties: {
    avatar: { type: 'string', cms: 'image' },
    images: { type: 'array', items: { type: 'string', cms: 'image' } },
  },
};

/** The values of the two documents: `gallery/a` has three images, `gallery/b` one avatar and none. */
const VALUES: Record<string, unknown> = {
  'gallery/a': {
    avatar: '',
    images: ['/images/one.png', '/images/two.png', '/images/three.png'],
  },
  'gallery/b': { avatar: '/images/b.png', images: [] },
};

/** A fake server with the collection's schema and the two documents. */
function galleryFetch(): FetchLike {
  return async (url) => {
    if (url === '/api/schema')
      return Response.json({
        collections: [{ name: 'gallery', schema: GALLERY_SCHEMA }],
      });
    const key = decodeURIComponent(url.split('key=')[1] ?? '');
    const value = VALUES[key];
    return value === undefined
      ? Response.json(
          { error: 'unknown-document', message: 'Unknown document' },
          { status: 404 },
        )
      : Response.json({
          key,
          file: `src/content/${key}.json`,
          format: 'json',
          editable: true,
          buildTime: false,
          revision: `r-${key}`,
          value,
        });
  };
}

/** Image uploads that the test finishes when it likes: each one is kept with its file and its finish. */
function pendingUploads() {
  const uploads: Array<{
    readonly file: Blob;
    readonly finish: (answer: ApiResult<MediaBody>) => void;
  }> = [];
  const services: FieldServices = {
    uploadImage: (file) =>
      new Promise((finish) => {
        uploads.push({ file, finish });
      }),
    listCollection: () => Promise.reject(new Error('not used')),
  };
  return { services, uploads };
}

/** Lets Preact render what the last change put on the page. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Chooses a file in the image input with this id, as the browser does, and sends its change event. */
function chooseFile(root: HTMLElement, id: string): void {
  const input = root.querySelector<HTMLInputElement>(`#${id}`);
  if (input === null) throw new Error(`no image input ${id}`);
  const file = new File(['png'], 'new.png', { type: 'image/png' });
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  input.dispatchEvent(new Event('change'));
}

/** A button of the form, by its label. */
function buttonNamed(root: HTMLElement, label: string): HTMLButtonElement {
  const button = [...root.querySelectorAll<HTMLButtonElement>('button')].find(
    (item) => item.getAttribute('aria-label') === label,
  );
  if (button === undefined) throw new Error(`no button ${label}`);
  return button;
}

/** A session and a form of the fake server, with its draft store, rendered into a detached element. */
async function galleryForm(services: FieldServices) {
  const store: DraftStore = createDraftStore();
  const session: DocumentSession = createDocumentSession({
    fetchImpl: galleryFetch(),
    store,
    changed: () => undefined,
  });
  await session.open('gallery/a');
  const root = document.createElement('div');
  render(
    <DocumentForm
      session={session}
      errors={[]}
      previewOrigin={undefined}
      services={services}
      strings={en}
    />,
    root,
  );
  await settled();
  return { root, session, store };
}

/** A session on `gallery/a` and its form, rendered at once: nothing is settled, so the page has not rendered again yet. */
async function galleryFormAtOnce(services: FieldServices) {
  const store: DraftStore = createDraftStore();
  const session: DocumentSession = createDocumentSession({
    fetchImpl: galleryFetch(),
    store,
    changed: () => undefined,
  });
  await session.open('gallery/a');
  const root = document.createElement('div');
  render(
    <DocumentForm
      session={session}
      errors={[]}
      previewOrigin={undefined}
      services={services}
      strings={en}
    />,
    root,
  );
  return { root, session, store };
}

describe('DocumentForm: an image upload that completes after its document or row changed (WORKPLAN 3.4d review)', () => {
  it('drops an upload that completes after the session moved to another document, before the page rendered again', async () => {
    const { services, uploads } = pendingUploads();
    const { root, session, store } = await galleryFormAtOnce(services);
    chooseFile(root, 'field-avatar');
    const opening = session.open('gallery/b');
    for (let i = 0; i < 6; i++) await Promise.resolve();
    uploads[0]?.finish({ ok: true, body: MEDIA });
    await opening;
    expect(store.entry('gallery/b')?.peek().value).toEqual({
      avatar: '/images/b.png',
      images: [],
    });
    expect(store.entry('gallery/a')?.peek().value).toEqual(VALUES['gallery/a']);
  });

  it('writes the URL to the field it was started for', async () => {
    const { services, uploads } = pendingUploads();
    const { root, store } = await galleryForm(services);
    chooseFile(root, 'field-avatar');
    uploads[0]?.finish({ ok: true, body: MEDIA });
    await settled();
    expect(store.entry('gallery/a')?.peek().value).toEqual({
      avatar: MEDIA_URL,
      images: ['/images/one.png', '/images/two.png', '/images/three.png'],
    });
  });

  it('drops the URL when the document is switched during the upload: the other draft is untouched', async () => {
    const { services, uploads } = pendingUploads();
    const { root, session, store } = await galleryForm(services);
    chooseFile(root, 'field-avatar');
    await session.open('gallery/b');
    await settled();
    uploads[0]?.finish({ ok: true, body: MEDIA });
    await settled();
    expect(session.value.peek()).toEqual({
      avatar: '/images/b.png',
      images: [],
    });
    expect(store.entry('gallery/b')?.peek().dirty).toBe(false);
    expect(store.entry('gallery/a')?.peek().value).toEqual(VALUES['gallery/a']);
    expect(store.entry('gallery/a')?.peek().dirty).toBe(false);
  });

  it('drops the URL when the same document is closed and opened again during the upload', async () => {
    const { services, uploads } = pendingUploads();
    const { root, session, store } = await galleryForm(services);
    chooseFile(root, 'field-avatar');
    await session.open('gallery/b');
    await settled();
    await session.open('gallery/a');
    await settled();
    uploads[0]?.finish({ ok: true, body: MEDIA });
    await settled();
    expect(store.entry('gallery/a')?.peek().value).toEqual(VALUES['gallery/a']);
    expect(store.entry('gallery/a')?.peek().dirty).toBe(false);
  });

  it('writes the URL to the row it was started for when the row moved during the upload', async () => {
    const { services, uploads } = pendingUploads();
    const { root, store } = await galleryForm(services);
    chooseFile(root, 'field-images-0');
    buttonNamed(root, 'Move item 1 down').click();
    await settled();
    uploads[0]?.finish({ ok: true, body: MEDIA });
    await settled();
    expect(store.entry('gallery/a')?.peek().value).toEqual({
      avatar: '',
      images: ['/images/two.png', MEDIA_URL, '/images/three.png'],
    });
  });

  it('drops the URL when the row was removed during the upload: the row that moved up is not written', async () => {
    const { services, uploads } = pendingUploads();
    const { root, store } = await galleryForm(services);
    chooseFile(root, 'field-images-1');
    buttonNamed(root, 'Remove item 2').click();
    await settled();
    uploads[0]?.finish({ ok: true, body: MEDIA });
    await settled();
    expect(store.entry('gallery/a')?.peek().value).toEqual({
      avatar: '',
      images: ['/images/one.png', '/images/three.png'],
    });
  });

  it('shows the failure of an upload that completes for the field it was started for', async () => {
    const { services, uploads } = pendingUploads();
    const { root, store } = await galleryForm(services);
    chooseFile(root, 'field-avatar');
    uploads[0]?.finish({
      ok: false,
      failure: { kind: 'http', status: 413, text: 'too big' },
    });
    await settled();
    expect(store.entry('gallery/a')?.peek().dirty).toBe(false);
    expect(root.querySelector('p.error')?.textContent).toBe(
      'The image was not uploaded: too big',
    );
  });
});
