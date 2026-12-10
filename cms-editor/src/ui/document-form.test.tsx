// @vitest-environment happy-dom
import { render } from 'preact';
import type { FieldError } from 'preview-protocol';
import { describe, expect, it, vi } from 'vitest';
import type { FetchLike } from '../api/api.ts';
import {
  createDocumentSession,
  type DocumentSession,
} from '../model/document-session.ts';
import { createDraftStore } from '../model/draft-store.ts';
import type { ImageState } from '../model/image-marks.ts';
import { en } from '../strings/en.ts';
import { DocumentForm } from './document-form.tsx';
import type { FieldServices } from './fields/field-props.ts';

/** The requests of the form's widgets, each answered with a network failure: no test here makes one. */
function servicesStub(): FieldServices {
  const failure = {
    ok: false as const,
    failure: { kind: 'network' as const, status: 0, text: 'no server' },
  };
  return {
    uploadImage: () => Promise.resolve(failure),
    listCollection: () => Promise.resolve(failure),
  };
}

const SCHEMA = {
  type: 'object',
  required: ['title'],
  properties: {
    title: { type: 'string' },
    description: { type: 'string', ui: { widget: 'textarea' } },
    image: { type: 'string', ui: { widget: 'public-image' } },
    date: { type: 'string', cms: 'date', format: 'date-time' },
    count: { type: 'number' },
    optionalCount: { anyOf: [{ type: 'number' }, { type: 'null' }] },
    optionalDate: {
      anyOf: [{ type: 'string', cms: 'date' }, { type: 'null' }],
    },
    flag: { type: 'boolean' },
    kind: { type: 'string', enum: ['a', 'b'] },
    tags: { type: 'array' },
    items: { type: 'array', items: { type: 'string' } },
    details: { type: 'object', properties: { name: { type: 'string' } } },
    hidden: { type: 'string', ui: { hidden: true } },
    nickname: { anyOf: [{ type: 'string' }, { type: 'null' }] },
    mood: { anyOf: [{ type: 'string', enum: ['a', 'b'] }, { type: 'null' }] },
    notes: { type: 'string', ui: { widget: 'markdown' } },
    day: { type: 'string', cms: 'date' },
    pending: { anyOf: [{ type: 'boolean' }, { type: 'null' }] },
  },
};

/** A schema with a required group and list, a hidden and an encoded child, a group under a refused key, and one list per item kind. */
const SHAPES = {
  type: 'object',
  required: ['settings', 'entries'],
  properties: {
    settings: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        secret: { type: 'string', ui: { hidden: true } },
        'first name': { type: 'string' },
      },
    },
    entries: { type: 'array', items: { type: 'string' } },
    numbers: { type: 'array', items: { type: 'number' } },
    flags: { type: 'array', items: { type: 'boolean' } },
    choices: {
      type: 'array',
      items: { type: 'string', enum: ['first', 'second'] },
    },
    objects: {
      type: 'array',
      items: { type: 'object', properties: { name: { type: 'string' } } },
    },
    unions: {
      type: 'array',
      items: { anyOf: [{ type: 'string' }, { type: 'number' }] },
    },
    constructor: { type: 'object', properties: { label: { type: 'string' } } },
    toString: { type: 'array', items: { type: 'string' } },
    grids: {
      type: 'array',
      items: { type: 'array', items: { type: 'string' } },
    },
    variants: {
      type: 'array',
      items: {
        oneOf: [
          {
            type: 'object',
            properties: {
              type: { const: 'text' },
              text: { type: 'string' },
              tags: { type: 'array', items: { type: 'string' } },
            },
            required: ['type', 'text'],
          },
          {
            type: 'object',
            properties: { type: { const: 'count' }, count: { type: 'number' } },
            required: ['type', 'count'],
          },
        ],
        cmsDiscriminator: 'type',
      },
    },
    slots: {
      type: 'array',
      items: {
        oneOf: [
          {
            type: 'object',
            properties: {
              type: { const: 'pair' },
              toString: { type: 'string' },
            },
          },
        ],
        cmsDiscriminator: 'type',
      },
    },
    hero: {
      oneOf: [{ type: 'object', properties: { type: { const: 'plain' } } }],
      cmsDiscriminator: 'type',
    },
    box: {
      type: 'object',
      properties: {
        label: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
        inner: {
          type: 'object',
          properties: { a: { type: 'string' }, b: { type: 'string' } },
        },
      },
    },
    people: {
      type: 'array',
      items: {
        type: 'object',
        properties: { first: { type: 'string' }, last: { type: 'string' } },
      },
    },
  },
};

const SHAPE_DOCS: Record<string, unknown> = {
  'shapes/a': {
    key: 'shapes/a',
    format: 'json',
    editable: true,
    revision: 's1',
    buildTime: false,
    buildTimeFields: ['settings', 'entries'],
    value: {
      settings: { name: 'Bob', secret: 's', 'first name': 'Ann' },
      entries: ['e1', 'e2', 'e3'],
      numbers: [1],
      flags: [true],
      choices: ['first'],
      objects: [{ name: 'x' }],
      unions: ['u'],
      box: { label: 'L', tags: ['t1'], inner: { a: 'x', b: 'y' } },
      people: [{ first: 'F', last: 'L' }],
    },
  },
  'shapes/empty': {
    key: 'shapes/empty',
    format: 'json',
    editable: true,
    revision: 's2',
    buildTime: false,
    value: {},
  },
  'shapes/blocks': {
    key: 'shapes/blocks',
    format: 'json',
    editable: true,
    revision: 's3',
    buildTime: false,
    value: {
      variants: [
        { type: 'text', text: 'hi', tags: ['a'] },
        { type: 'count', count: 3 },
      ],
      slots: [{ type: 'pair', toString: 'x' }],
    },
  },
  'shapes/encoded': {
    key: 'shapes/encoded',
    format: 'json',
    editable: true,
    revision: 's9',
    buildTime: false,
    value: { 'blocks@home': [{ type: 'text', text: 'hi' }] },
  },
  'shapes/odd': {
    key: 'shapes/odd',
    format: 'json',
    editable: true,
    revision: 's4',
    buildTime: false,
    value: { variants: [{ type: 'quote' }, null, 'plain'] },
  },
  'shapes/locked': {
    key: 'shapes/locked',
    format: 'json',
    editable: false,
    revision: 's5',
    buildTime: false,
    value: { variants: [{ type: 'text', text: 'x' }] },
  },
  'shapes/keys': {
    key: 'shapes/keys',
    format: 'json',
    editable: true,
    revision: 's6',
    buildTime: false,
    value: { settings: { name: 'Bob', undefined: 'u' } },
  },
  'shapes/refused': {
    key: 'shapes/refused',
    format: 'json',
    editable: true,
    revision: 's8',
    buildTime: false,
    value: {
      settings: { name: 'Bob' },
      entries: ['e1'],
      constructor: { label: 'L' },
      toString: ['x'],
    },
  },
  'shapes/built': {
    key: 'shapes/built',
    format: 'json',
    editable: true,
    revision: 's7',
    buildTime: false,
    buildTimeFields: ['variants'],
    value: { variants: [{ type: 'text', text: 'hi' }] },
  },
};

// A list whose key needs encoding in a DOM id (WORKPLAN 3.4f review): `blocks@home` is the variants list under another key.
Object.assign(SHAPES.properties, { 'blocks@home': SHAPES.properties.variants });

const VALUE = {
  title: 'Hello',
  description: 'a\nb',
  image: '/images/a.png',
  date: '2025-04-04T05:00:00Z',
  count: 2,
  flag: true,
  kind: 'a',
  tags: ['x'],
  items: ['first', 'second'],
  details: { name: 'Alice', extra: 'kept' },
  hidden: 'h',
  extra: 1,
};

const PREVIEW = 'http://preview.localhost:4401';

/** A fake fetch: the schema (blog, and a read-only collection), and the documents by key. */
function fakeFetch(): FetchLike {
  return async (url) => {
    if (url === '/api/schema')
      return Response.json({
        collections: [
          { name: 'blog', schema: SCHEMA },
          { name: 'shapes', schema: SHAPES },
          { name: 'fixtures', schema: SCHEMA, readOnly: true },
          {
            name: 'reserved',
            schema: {
              type: 'object',
              properties: {
                constructor: { type: 'string' },
                title: { type: 'string' },
              },
            },
          },
          {
            name: 'solo',
            schema: {
              type: 'object',
              properties: { name: { type: 'string' } },
            },
          },
          {
            name: 'keyed',
            schema: {
              type: 'object',
              properties: {
                '': { type: 'string' },
                title: { type: 'string' },
              },
            },
          },
        ],
      });
    const key = decodeURIComponent(url.split('key=')[1] ?? '');
    const docs: Record<string, unknown> = {
      ...SHAPE_DOCS,
      'blog/a': {
        key: 'blog/a',
        format: 'json',
        editable: true,
        revision: 'r1',
        buildTime: false,
        value: VALUE,
      },
      'blog/md': {
        key: 'blog/md',
        format: 'md',
        editable: true,
        revision: 'r2',
        buildTime: false,
        value: { data: { title: 'T' }, body: 'Text' },
      },
      'fixtures/f': {
        key: 'fixtures/f',
        format: 'json',
        editable: true,
        revision: 'r3',
        buildTime: false,
        value: { title: 'F' },
      },
      'blog/mismatch': {
        key: 'blog/mismatch',
        format: 'json',
        editable: true,
        revision: 'r5',
        buildTime: false,
        value: { title: 3 },
      },
      'data:src/config.json': {
        key: 'data:src/config.json',
        format: 'json',
        editable: true,
        revision: 'r4',
        buildTime: false,
        value: { site: 'x' },
      },
      'blog/empty': {
        key: 'blog/empty',
        format: 'json',
        editable: true,
        revision: 'r6',
        buildTime: false,
        value: {},
      },
      'blog/paths': {
        key: 'blog/paths',
        format: 'json',
        editable: true,
        revision: 'r7',
        buildTime: false,
        value: { title: '/not-an-image', image: 'relative.png' },
      },
      'blog/mdx': {
        key: 'blog/mdx',
        format: 'mdx',
        editable: true,
        revision: 'r8',
        buildTime: false,
        value: { data: { title: 'T' }, body: 'Text' },
      },
      'blog/built': {
        key: 'blog/built',
        format: 'json',
        editable: true,
        revision: 'r9',
        buildTime: false,
        buildTimeFields: ['title'],
        value: { title: 'B' },
      },
      'blog/unwritable': {
        key: 'blog/unwritable',
        format: 'json',
        editable: false,
        revision: 'r10',
        buildTime: false,
        value: { title: 'U' },
      },
      'blog/broken': {
        key: 'blog/broken',
        format: 'json',
        editable: false,
        revision: null,
        buildTime: false,
        error: { code: 'parse-error', message: 'Unexpected token' },
      },
      'reserved/x': {
        key: 'reserved/x',
        format: 'json',
        editable: true,
        revision: 'r12',
        buildTime: false,
        value: { constructor: 'c', title: 't', toString: 'z' },
      },
      'solo/x': {
        key: 'solo/x',
        format: 'json',
        editable: true,
        revision: 'r11',
        buildTime: false,
        value: { name: 'n', extra: 1 },
      },
      'keyed/a': {
        key: 'keyed/a',
        format: 'json',
        editable: true,
        revision: 'r13',
        buildTime: false,
        value: { '': 'empty key', title: 'T', extra: 1 },
      },
    };
    const doc = docs[key];
    return doc === undefined
      ? Response.json(
          { error: 'unknown-document', message: 'Unknown document' },
          { status: 404 },
        )
      : Response.json(doc);
  };
}

/** A form of an opened document, rendered into a detached element. */
async function formOf(
  key: string,
  errors: readonly FieldError[] = [],
  origin: string | null = PREVIEW,
) {
  const store = createDraftStore();
  const changed = vi.fn();
  const session = createDocumentSession({
    fetchImpl: fakeFetch(),
    store,
    changed,
  });
  await session.open(key);
  const root = document.createElement('div');
  render(
    <DocumentForm
      session={session}
      errors={errors}
      previewOrigin={origin ?? undefined}
      services={servicesStub()}
      strings={en}
    />,
    root,
  );
  return { root, session, changed };
}

/** The input, text area or select of the field with this label text. */
function controlOf(root: HTMLElement, label: string): HTMLElement {
  const field = [...root.querySelectorAll<HTMLElement>('.field')].find(
    (item) => item.querySelector('.label')?.firstChild?.textContent === label,
  );
  const control = field?.querySelector<HTMLElement>('input, textarea, select');
  if (control === undefined || control === null)
    throw new Error(`no control for ${label}`);
  return control;
}

/** Lets Preact render what the last change put on the page. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Types into a field the way the browser does: its value, then an input event. */
function typeInto(control: HTMLElement, text: string, event = 'input') {
  (control as HTMLInputElement).value = text;
  control.dispatchEvent(new Event(event));
}

describe('DocumentForm: the widgets of a document (PHASE-3-DESIGN 5.2)', () => {
  it('keeps two list additions made before the form renders again', async () => {
    const { root, session } = await formOf('blog/a');
    const list = [...root.querySelectorAll('fieldset')].find(
      (field) => field.querySelector('legend')?.textContent === 'Items',
    );
    const add = [...(list?.querySelectorAll('button') ?? [])].find(
      (button) => button.textContent === 'Add item',
    );
    if (add === undefined) throw new Error('add button missing');
    add.click();
    add.click();
    expect(session.value.value).toMatchObject({
      items: ['first', 'second', '', ''],
    });
  });

  it('keeps an item edit followed by an add before the form renders again', async () => {
    const { root, session } = await formOf('blog/a');
    const list = [...root.querySelectorAll('fieldset')].find(
      (field) => field.querySelector('legend')?.textContent === 'Items',
    );
    const input = list?.querySelector('input');
    const add = [...(list?.querySelectorAll('button') ?? [])].find(
      (button) => button.textContent === 'Add item',
    );
    if (input === null || input === undefined || add === undefined)
      throw new Error('list control missing');
    typeInto(input, 'edited');
    add.click();
    expect(session.value.value).toMatchObject({
      items: ['edited', 'second', ''],
    });
  });
  it('adds, edits, moves and removes list items without changing other fields', async () => {
    const { root, session } = await formOf('blog/a');
    const list = [...root.querySelectorAll('fieldset')].find(
      (field) => field.querySelector('legend')?.textContent === 'Items',
    );
    if (list === undefined) throw new Error('list missing');
    const buttons = (name: string) =>
      [...list.querySelectorAll('button')].filter(
        (button) => button.textContent === name,
      );
    expect(buttons('Move up')[0]?.disabled).toBe(true);
    expect(buttons('Move down')[1]?.disabled).toBe(true);
    buttons('Add item')[0]?.click();
    await settled();
    expect(session.value.value).toMatchObject({
      items: ['first', 'second', ''],
    });
    const inputs = list.querySelectorAll('input');
    const added = inputs[2];
    if (added === undefined) throw new Error('item missing');
    typeInto(added, 'third');
    await settled();
    buttons('Move up')[2]?.click();
    await settled();
    expect(session.value.value).toMatchObject({
      items: ['first', 'third', 'second'],
    });
    buttons('Move down')[0]?.click();
    await settled();
    expect(session.value.value).toMatchObject({
      items: ['third', 'first', 'second'],
    });
    buttons('Remove')[1]?.click();
    expect(session.value.value).toMatchObject({
      items: ['third', 'second'],
      title: 'Hello',
    });
  });

  it('shows a collapsible group and keeps unknown keys when editing', async () => {
    const { root, session } = await formOf('blog/a');
    const group = root.querySelector('details');
    expect(group?.open).toBe(true);
    expect(group?.querySelector('summary')?.textContent).toBe('Details');
    typeInto(controlOf(root, 'Name'), 'Bob');
    expect(session.value.value).toMatchObject({
      details: { name: 'Bob', extra: 'kept' },
    });
    if (group !== null) group.open = false;
    expect(group?.open).toBe(false);
  });
  it('renders one widget per visible field, in the schema order, with the value of the draft', async () => {
    const { root } = await formOf('blog/a');
    const labels = [...root.querySelectorAll('.field > label > .label')].map(
      (label) => label.firstChild?.textContent,
    );
    expect(labels).toStrictEqual([
      'Title',
      'Description',
      'Image',
      'Date',
      'Count',
      'OptionalCount',
      'OptionalDate',
      'Flag',
      'Kind',
      'Tags',
      'Items',
      'Items',
      'Name',
      'Nickname',
      'Mood',
      'Notes',
      'Day',
      'Pending',
      'extra',
    ]);
    expect(controlOf(root, 'Title').tagName).toBe('INPUT');
    expect((controlOf(root, 'Title') as HTMLInputElement).value).toBe('Hello');
    expect(controlOf(root, 'Description').tagName).toBe('TEXTAREA');
    expect((controlOf(root, 'Count') as HTMLInputElement).value).toBe('2');
    expect((controlOf(root, 'Flag') as HTMLInputElement).checked).toBe(true);
    expect((controlOf(root, 'Kind') as HTMLSelectElement).value).toBe('a');
    expect((controlOf(root, 'Tags') as HTMLTextAreaElement).value).toBe(
      '[\n  "x"\n]',
    );
  });

  it('shows a date-time in the input form of its value, and writes it back in the same form', async () => {
    const { root, session } = await formOf('blog/a');
    const date = controlOf(root, 'Date') as HTMLInputElement;
    expect(date.type).toBe('datetime-local');
    // A browser shows a date-time without its zero seconds.
    expect(date.value).toBe('2025-04-04T05:00');
    typeInto(date, '2026-01-02T06:30:10', 'change');
    expect(session.value.value).toMatchObject({
      date: '2026-01-02T06:30:10Z',
    });
  });

  it('gives a public image a thumbnail on the preview', async () => {
    const { root } = await formOf('blog/a');
    const thumbnail = root.querySelector<HTMLImageElement>('img.thumbnail');
    expect(thumbnail?.getAttribute('src')).toBe(`${PREVIEW}/images/a.png`);
    expect(thumbnail?.getAttribute('alt')).toBe('Thumbnail of /images/a.png');
  });

  it('keeps the other fields, the hidden field and the body out of the list of fields', async () => {
    const { root } = await formOf('blog/a');
    expect(
      [...root.querySelectorAll('fieldset legend')].map(
        (legend) => legend.textContent,
      ),
    ).toContain('Other fields');
    expect(controlOf(root, 'extra').tagName).toBe('TEXTAREA');
    expect(root.textContent).not.toContain('Hidden');
    expect(root.querySelector('[id="field-%23body"]')).toBeNull();
  });

  it('gives the body of a Markdown document its own text area, in the monospace class', async () => {
    const { root, session } = await formOf('blog/md');
    const body = root.querySelector<HTMLTextAreaElement>(
      'textarea[id="field-%23body"]',
    );
    expect(body?.value).toBe('Text');
    typeInto(body as HTMLElement, 'Changed');
    expect(session.value.value).toStrictEqual({
      data: { title: 'T' },
      body: 'Changed',
    });
  });

  it('edits a Markdown field in data, and not at the top of the value', async () => {
    const { root, session } = await formOf('blog/md');
    typeInto(controlOf(root, 'Title'), 'New');
    expect(session.value.value).toStrictEqual({
      data: { title: 'New' },
      body: 'Text',
    });
  });

  it('gives a document that is one json field the whole value, with no body and no other fields', async () => {
    const { root } = await formOf('data:src/config.json');
    expect(root.querySelectorAll('.field')).toHaveLength(1);
    expect(root.querySelector('fieldset')).toBeNull();
    expect(root.querySelector('.label')?.firstChild?.textContent).toBe(
      'Document',
    );
    expect((root.querySelector('textarea') as HTMLTextAreaElement).value).toBe(
      '{\n  "site": "x"\n}',
    );
  });

  it('shows the reason and disables every widget of a read-only collection', async () => {
    const { root } = await formOf('fixtures/f');
    expect(root.querySelector('p[role="note"]')?.textContent).toBe(
      en.readOnlyCollection,
    );
    for (const control of root.querySelectorAll('input, textarea, select'))
      expect((control as HTMLInputElement).disabled).toBe(true);
  });
});

describe('DocumentForm: edits go to the draft (WORKPLAN 3.4a)', () => {
  it('writes a text edit to its field, and tells the shell once', async () => {
    const { root, session, changed } = await formOf('blog/a');
    typeInto(controlOf(root, 'Title'), 'New title');
    expect(session.value.value).toMatchObject({ title: 'New title' });
    expect(changed).toHaveBeenCalledExactlyOnceWith();
  });

  it('writes a number, a boolean and an enum option', async () => {
    const { root, session } = await formOf('blog/a');
    typeInto(controlOf(root, 'Count'), '7', 'change');
    controlOf(root, 'Flag').dispatchEvent(new Event('change'));
    (controlOf(root, 'Flag') as HTMLInputElement).checked = false;
    controlOf(root, 'Flag').dispatchEvent(new Event('change'));
    typeInto(controlOf(root, 'Kind'), 'b', 'change');
    expect(session.value.value).toMatchObject({
      count: 7,
      flag: false,
      kind: 'b',
    });
  });

  it('writes a json field when its text parses, and keeps the last valid value while the text does not', async () => {
    const { root, session } = await formOf('blog/a');
    const tags = controlOf(root, 'Tags');
    typeInto(tags, '["y", "z"]');
    expect(session.value.value).toMatchObject({ tags: ['y', 'z'] });
    typeInto(tags, '["y",');
    expect(session.value.value).toMatchObject({ tags: ['y', 'z'] });
    await settled();
    expect(
      root.querySelector('.field[data-invalid="true"] .error')?.textContent,
    ).toMatch(/^Not valid JSON: /);
  });

  it('writes an edit of a field that the schema does not name, and keeps the rest of the value', async () => {
    const { root, session } = await formOf('blog/a');
    typeInto(controlOf(root, 'extra'), '2');
    expect(session.value.value).toMatchObject({ extra: 2, title: 'Hello' });
  });

  it('writes an empty value for a cleared non-nullable count', async () => {
    const { root, session } = await formOf('blog/a');
    typeInto(controlOf(root, 'Count'), '', 'change');
    expect(session.value.value).toMatchObject({ count: '' });
  });

  it('writes null for cleared nullable number and date fields', async () => {
    const { root, session } = await formOf('blog/a');
    typeInto(controlOf(root, 'OptionalCount'), '3', 'change');
    typeInto(controlOf(root, 'OptionalDate'), '2025-04-04', 'change');
    typeInto(controlOf(root, 'OptionalCount'), '', 'change');
    typeInto(controlOf(root, 'OptionalDate'), '', 'change');
    expect(session.value.value).toMatchObject({
      optionalCount: null,
      optionalDate: null,
    });
  });
});

/** The fieldset of a list or a group, by the start of its legend text (a required one adds its word). */
function fieldsetNamed(root: HTMLElement, legend: string): HTMLElement {
  const field = [...root.querySelectorAll<HTMLElement>('fieldset')].find(
    (item) => item.querySelector('legend')?.textContent?.startsWith(legend),
  );
  if (field === undefined) throw new Error(`no fieldset ${legend}`);
  return field;
}

/** The message a list or a group shows itself: a p.error among its own children, not among its rows' (3.4e). */
function ownErrorOf(fieldset: HTMLElement): string | undefined {
  return (
    [...fieldset.children].find((child) => child.matches('p.error'))
      ?.textContent ?? undefined
  );
}

/** The rows of a list: the blocks directly under its fieldset, one for each item. */
function rowsOf(list: HTMLElement): HTMLElement[] {
  return [...list.children].filter(
    (child): child is HTMLElement => child.tagName === 'DIV',
  );
}

describe('DocumentForm: 422 messages on nested fields and row handlers (WORKPLAN 3.4e)', () => {
  it('puts a message of a field in a list item under that field, inside the item', async () => {
    const errors: FieldError[] = [
      {
        key: 'shapes/blocks',
        path: ['variants', 1, 'count'],
        message: 'Expected a count',
      },
    ];
    const { root } = await formOf('shapes/blocks', errors);
    expect(
      controlOf(root, 'Count').closest('.field')?.querySelector('.error')
        ?.textContent,
    ).toBe('Expected a count');
    expect(ownErrorOf(fieldsetNamed(root, 'Variants'))).toBeUndefined();
  });

  it('puts a message of a list item on the list, when the path is the item itself', async () => {
    const errors: FieldError[] = [
      { key: 'shapes/blocks', path: ['variants', 0], message: 'Not a block' },
    ];
    const { root } = await formOf('shapes/blocks', errors);
    expect(ownErrorOf(fieldsetNamed(root, 'Variants'))).toBe('Not a block');
  });

  it('puts a message of a field in a group under that field', async () => {
    const errors: FieldError[] = [
      { key: 'shapes/a', path: ['settings', 'name'], message: 'Name taken' },
    ];
    const { root } = await formOf('shapes/a', errors);
    expect(
      controlOf(root, 'Name').closest('.field')?.querySelector('.error')
        ?.textContent,
    ).toBe('Name taken');
  });

  it('opens a collapsed group when a 422 names a field inside it', async () => {
    const { root, session } = await formOf('shapes/a');
    groupOf(root, 'Settings').open = false;
    render(
      <DocumentForm
        session={session}
        errors={[
          {
            key: 'shapes/a',
            path: ['settings', 'name'],
            message: 'Name taken',
          },
        ]}
        previewOrigin={PREVIEW}
        services={servicesStub()}
        strings={en}
      />,
      root,
    );
    expect(groupOf(root, 'Settings').open).toBe(true);
    expect(
      controlOf(root, 'Name').closest('.field')?.querySelector('.error')
        ?.textContent,
    ).toBe('Name taken');
  });

  it('opens a collapsed group for a new 422 with the same text on another field, and keeps it closed on an unrelated render', async () => {
    const shown = (path: FieldError['path']) => (
      <DocumentForm
        session={session}
        errors={[{ key: 'shapes/a', path, message: 'Invalid input' }]}
        previewOrigin={PREVIEW}
        services={servicesStub()}
        strings={en}
      />
    );
    const { root, session } = await formOf('shapes/a', [
      { key: 'shapes/a', path: ['settings', 'name'], message: 'Invalid input' },
    ]);
    groupOf(root, 'Settings').open = false;
    render(shown(['settings', 'name']), root);
    expect(groupOf(root, 'Settings').open).toBe(false);
    render(shown(['settings', 'first name']), root);
    expect(groupOf(root, 'Settings').open).toBe(true);
  });

  it('opens a collapsed group for a new 422 whose message holds a line shaped like another error, and keeps it closed on an unrelated render', async () => {
    const shown = (errors: readonly FieldError[]) => (
      <DocumentForm
        session={session}
        errors={errors}
        previewOrigin={PREVIEW}
        services={servicesStub()}
        strings={en}
      />
    );
    const two: FieldError[] = [
      { key: 'shapes/a', path: ['settings', 'name'], message: 'Invalid input' },
      {
        key: 'shapes/a',
        path: ['settings', 'first name'],
        message: 'Invalid input',
      },
    ];
    const one: FieldError[] = [
      {
        key: 'shapes/a',
        path: ['settings', 'name'],
        message: 'Invalid input\n["first name"]=Invalid input',
      },
    ];
    const { root, session } = await formOf('shapes/a', two);
    groupOf(root, 'Settings').open = false;
    render(shown(two), root);
    expect(groupOf(root, 'Settings').open).toBe(false);
    render(shown(one), root);
    expect(groupOf(root, 'Settings').open).toBe(true);
  });

  it('gives the rows of a list that another write replaced keys of their own, so a new row takes writes', async () => {
    const { root, session } = await formOf('shapes/a');
    session.write(['entries'], ['x', 'y', 'z', 'w']);
    await settled();
    const rows = rowsOf(fieldsetNamed(root, 'Entries'));
    expect(rows).toHaveLength(4);
    const last = rows[3]?.querySelector('input');
    if (last === undefined || last === null) throw new Error('no row input');
    typeInto(last, 'W');
    expect(session.value.value).toMatchObject({
      entries: ['x', 'y', 'z', 'W'],
    });
  });

  it('gives the surviving rows new keys when the list is replaced, so no row keeps a stale key', async () => {
    const { root, session } = await formOf('shapes/a');
    const [first] = rowsOf(fieldsetNamed(root, 'Entries'));
    session.write(['entries'], ['x', 'y', 'z']);
    await settled();
    const [again] = rowsOf(fieldsetNamed(root, 'Entries'));
    expect(first).toBeDefined();
    expect(again).not.toBe(first);
  });

  it('acts on the row each remove button was drawn for, when two are pressed before the form renders again', async () => {
    const { root, session } = await formOf('shapes/a');
    const removes = [
      ...fieldsetNamed(root, 'Entries').querySelectorAll('button'),
    ].filter((button) => button.textContent === en.removeItem);
    expect(removes).toHaveLength(3);
    removes[0]?.click();
    removes[2]?.click();
    expect(session.value.value).toMatchObject({ entries: ['e2'] });
  });

  it('writes nothing for a group or a list under a refused key, since setPath would throw for it', async () => {
    // A refused key reads as no value (getPath), so the list has no rows: its add button is the write that is left.
    const { root, session } = await formOf('shapes/refused');
    const before = session.value.value;
    const write = vi.spyOn(session, 'write');
    const child = root.querySelector<HTMLElement>(
      '[id="field-constructor-label"]',
    );
    if (child === null) throw new Error('no refused group field');
    typeInto(child, 'x');
    const add = [
      ...fieldsetNamed(root, 'ToString').querySelectorAll('button'),
    ].find((button) => button.textContent === en.addItem);
    add?.click();
    expect(write).not.toHaveBeenCalled();
    expect(session.value.value).toBe(before);
  });
});

describe('DocumentForm: messages (PHASE-3-DESIGN 5.5)', () => {
  it('marks an empty required field before any round trip', async () => {
    const { root } = await formOf('blog/a');
    typeInto(controlOf(root, 'Title'), '');
    await settled();
    const field = controlOf(root, 'Title').closest('.field');
    expect(field?.getAttribute('data-invalid')).toBe('true');
    expect(field?.querySelector('.error')?.textContent).toBe(en.requiredField);
  });

  it('marks the required word beside the label of a required field', async () => {
    const { root } = await formOf('blog/a');
    expect(
      controlOf(root, 'Title').closest('.field')?.querySelector('.required')
        ?.textContent,
    ).toBe(` ${en.requiredMark}`);
    expect(
      controlOf(root, 'Count').closest('.field')?.querySelector('.required'),
    ).toBeNull();
  });

  it('puts the message of a 422 under the field it names, and the document message above the form', async () => {
    const errors: FieldError[] = [
      { key: 'blog/a', path: ['count'], message: 'Expected number' },
      { key: 'blog/a', path: [], message: 'Whole document is wrong' },
      { key: 'other/b', path: ['title'], message: 'Not this one' },
    ];
    const { root } = await formOf('blog/a', errors);
    expect(
      controlOf(root, 'Count').closest('.field')?.querySelector('.error')
        ?.textContent,
    ).toBe('Expected number');
    expect(root.querySelector('section > p[role="alert"]')?.textContent).toBe(
      'Whole document is wrong',
    );
    expect(root.textContent).not.toContain('Not this one');
  });

  it('shows a 422 at the field named "" under that field, apart from a 422 at the whole file (3.5d)', async () => {
    const errors: FieldError[] = [
      { key: 'keyed/a', path: [''], message: 'Empty key is wrong' },
      { key: 'keyed/a', path: [], message: 'Whole file is wrong' },
    ];
    const { root } = await formOf('keyed/a', errors);
    expect(root.querySelector('section > p[role="alert"]')?.textContent).toBe(
      'Whole file is wrong',
    );
    const fieldErrors = [...root.querySelectorAll('.error')].map(
      (element) => element.textContent,
    );
    expect(fieldErrors).toStrictEqual(['Empty key is wrong']);
  });

  it('notes a value that does not fit its field, and edits that field as json', async () => {
    const { root } = await formOf('blog/mismatch');
    expect(root.querySelector('.note')?.textContent).toBe(en.valueMismatch);
    expect(controlOf(root, 'Title').tagName).toBe('TEXTAREA');
    expect(root.querySelector('.field .note')).not.toBeNull();
  });

  it('shows a failed open where the form was, and no document when none is open', async () => {
    const store = createDraftStore();
    const session = createDocumentSession({
      fetchImpl: fakeFetch(),
      store,
      changed: vi.fn(),
    });
    await session.open('blog/missing');
    const root = document.createElement('div');
    render(
      <DocumentForm
        session={session}
        errors={[]}
        previewOrigin={undefined}
        services={servicesStub()}
        strings={en}
      />,
      root,
    );
    expect(root.querySelector('p[role="alert"]')?.textContent).toBe(
      'Could not open the document: Unknown document',
    );
    expect(root.textContent).toContain(en.noDocumentOpen);
  });
});

describe('DocumentForm: the widgets, their states and their ids (3.4a review)', () => {
  it('gives each control the id of its path', async () => {
    const { root } = await formOf('blog/a');
    expect(root.querySelector('#field-title')?.tagName).toBe('INPUT');
    expect(root.querySelector('#field-count')?.tagName).toBe('INPUT');
  });

  it('leaves the widgets of an editable document enabled', async () => {
    const { root } = await formOf('blog/a');
    expect((controlOf(root, 'Title') as HTMLInputElement).disabled).toBe(false);
  });

  it('shows the reason of a document the format does not write, and disables its widgets', async () => {
    const { root } = await formOf('blog/unwritable');
    expect(root.querySelector('p[role="note"]')?.textContent).toBe(
      en.readOnlyFormat,
    );
    expect((controlOf(root, 'Title') as HTMLInputElement).disabled).toBe(true);
  });

  it('shows no note and no alert for an editable document with no failure', async () => {
    const { root } = await formOf('blog/a');
    expect(root.querySelector('p[role="note"]')).toBeNull();
    expect(root.querySelector('p[role="alert"]')).toBeNull();
  });

  it('shows a failed open above the form, and keeps the document that was open', async () => {
    const session = createDocumentSession({
      fetchImpl: fakeFetch(),
      store: createDraftStore(),
      changed: vi.fn(),
    });
    await session.open('blog/a');
    await session.open('blog/missing');
    const root = document.createElement('div');
    render(
      <DocumentForm
        session={session}
        errors={[]}
        previewOrigin={PREVIEW}
        services={servicesStub()}
        strings={en}
      />,
      root,
    );
    expect(root.querySelector('section > p[role="alert"]')?.textContent).toBe(
      'Could not open the document: Unknown document',
    );
    expect(root.querySelector('h2')?.textContent).toBe(
      en.editingDocument('blog/a'),
    );
  });

  it('shows no document and no alert when none is open and none failed', () => {
    const session = createDocumentSession({
      fetchImpl: fakeFetch(),
      store: createDraftStore(),
      changed: vi.fn(),
    });
    const root = document.createElement('div');
    render(
      <DocumentForm
        session={session}
        errors={[]}
        previewOrigin={PREVIEW}
        services={servicesStub()}
        strings={en}
      />,
      root,
    );
    expect(root.querySelector('p[role="alert"]')).toBeNull();
    expect(root.textContent).toContain(en.noDocumentOpen);
  });

  it('shows a message of the whole file in its field, not above the form', async () => {
    const { root } = await formOf('data:src/config.json', [
      { key: 'data:src/config.json', path: [], message: 'Whole wrong' },
    ]);
    expect(root.querySelector('section > p[role="alert"]')).toBeNull();
    expect(root.querySelector('.field .error')?.textContent).toBe(
      'Whole wrong',
    );
  });

  it('keeps the other fields of a one-field schema, which is not a whole file', async () => {
    const { root } = await formOf('solo/x');
    expect(root.querySelector('fieldset legend')?.textContent).toBe(
      'Other fields',
    );
    expect(controlOf(root, 'extra').tagName).toBe('TEXTAREA');
  });

  it('does not take a field named "" beside another field for the whole file', async () => {
    const { root } = await formOf('keyed/a');
    expect(root.querySelector('fieldset legend')?.textContent).toBe(
      'Other fields',
    );
    expect(controlOf(root, 'extra').tagName).toBe('TEXTAREA');
  });

  it('marks a widget invalid while it has an error, and only then', async () => {
    const errors: FieldError[] = [
      { key: 'blog/a', path: ['nickname'], message: 'N' },
      { key: 'blog/a', path: ['description'], message: 'D' },
      { key: 'blog/a', path: ['image'], message: 'I' },
      { key: 'blog/a', path: ['notes'], message: 'M' },
      { key: 'blog/a', path: ['count'], message: 'C' },
      { key: 'blog/a', path: ['date'], message: 'Dt' },
    ];
    const { root } = await formOf('blog/a', errors);
    for (const label of [
      'Nickname',
      'Description',
      'Image',
      'Notes',
      'Count',
      'Date',
    ])
      expect(controlOf(root, label).getAttribute('aria-invalid')).toBe('true');
    for (const label of ['Title', 'Day'])
      expect(controlOf(root, label).getAttribute('aria-invalid')).toBeNull();
  });

  it('writes the edits of a text area, a public image and a Markdown field to their fields', async () => {
    const { root, session } = await formOf('blog/a');
    typeInto(controlOf(root, 'Description'), 'new text');
    typeInto(controlOf(root, 'Image'), '/images/b.png');
    typeInto(controlOf(root, 'Notes'), '# head');
    expect(session.value.value).toMatchObject({
      description: 'new text',
      image: '/images/b.png',
      notes: '# head',
    });
  });

  it('writes null when a nullable text is cleared, and "" when a required text is cleared', async () => {
    const { root, session } = await formOf('blog/a');
    typeInto(controlOf(root, 'Nickname'), 'Ann');
    expect(session.value.value).toMatchObject({ nickname: 'Ann' });
    typeInto(controlOf(root, 'Nickname'), '');
    expect(session.value.value).toMatchObject({ nickname: null });
    typeInto(controlOf(root, 'Title'), '');
    expect(session.value.value).toMatchObject({ title: '' });
  });

  it('offers a clear choice only for a nullable select, and writes null for it', async () => {
    const { root, session } = await formOf('blog/a');
    const kind = controlOf(root, 'Kind') as HTMLSelectElement;
    const mood = controlOf(root, 'Mood') as HTMLSelectElement;
    expect([...kind.options].map((option) => option.value)).toStrictEqual([
      'a',
      'b',
    ]);
    expect([...mood.options].map((option) => option.value)).toStrictEqual([
      '',
      'a',
      'b',
    ]);
    typeInto(mood, 'b', 'change');
    typeInto(mood, '', 'change');
    expect(session.value.value).toMatchObject({ mood: null });
  });

  it('shows an absent value empty or unchecked, and marks no absent optional field', async () => {
    const { root } = await formOf('blog/empty');
    const count = controlOf(root, 'Count') as HTMLInputElement;
    expect(count.value).toBe('');
    expect(count.closest('.field')?.getAttribute('data-invalid')).toBeNull();
    expect((controlOf(root, 'Flag') as HTMLInputElement).checked).toBe(false);
    expect((controlOf(root, 'Title') as HTMLInputElement).value).toBe('');
  });

  it('shows an absent date-time as a date-time input, and an absent date as a date input', async () => {
    const { root } = await formOf('blog/empty');
    expect((controlOf(root, 'Date') as HTMLInputElement).type).toBe(
      'datetime-local',
    );
    expect((controlOf(root, 'Day') as HTMLInputElement).type).toBe('date');
  });

  it('writes an empty value for a cleared non-nullable date', async () => {
    const { root, session } = await formOf('blog/a');
    typeInto(controlOf(root, 'Date'), '', 'change');
    expect(session.value.value).toMatchObject({ date: '' });
  });

  it('writes nothing for a number it cannot read', async () => {
    const { root, session } = await formOf('blog/a');
    typeInto(controlOf(root, 'Count'), 'Infinity', 'change');
    expect(session.value.value).toMatchObject({ count: 2 });
  });

  it('gives no thumbnail without a preview origin, nor to a path that is not on the site', async () => {
    const { root } = await formOf('blog/a', [], null);
    expect(root.querySelector('img.thumbnail')).toBeNull();
    const relative = await formOf('blog/paths');
    expect(relative.root.querySelector('img.thumbnail')).toBeNull();
  });

  it('gives the note of a build-time field and of an MDX body, and no note to a plain field', async () => {
    const built = await formOf('blog/built');
    expect(
      controlOf(built.root, 'Title').closest('.field')?.querySelector('.note')
        ?.textContent,
    ).toBe(en.appliesAfterRebuild);
    const mdx = await formOf('blog/mdx');
    expect(
      mdx.root
        .querySelector('[id="field-%23body"]')
        ?.closest('.field')
        ?.querySelector('.note')?.textContent,
    ).toBe(en.bodyPreviewAfterSave);
    expect(
      controlOf(mdx.root, 'Title').closest('.field')?.querySelector('.note'),
    ).toBeNull();
  });

  it('marks the json text invalid while it does not parse, and shows what was typed', async () => {
    const { root, session } = await formOf('blog/a');
    const tags = controlOf(root, 'Tags') as HTMLTextAreaElement;
    typeInto(tags, '["y",');
    await settled();
    expect(tags.value).toBe('["y",');
    expect(tags.getAttribute('aria-invalid')).toBe('true');
    expect(tags.getAttribute('spellcheck')).toBeNull();
    typeInto(tags, '["y"]');
    await settled();
    expect(tags.getAttribute('aria-invalid')).toBeNull();
    expect(tags.closest('.field')?.getAttribute('data-invalid')).toBeNull();
    expect(session.value.value).toMatchObject({ tags: ['y'] });
  });

  it('shows an absent text as empty, also after it had a value', async () => {
    const { root, session } = await formOf('blog/a');
    session.write(['title'], undefined);
    await settled();
    expect((controlOf(root, 'Title') as HTMLInputElement).value).toBe('');
  });

  it('clears a nullable boolean to null, and shows the blank state for null', async () => {
    const { root, session } = await formOf('blog/a');
    const pending = controlOf(root, 'Pending') as HTMLSelectElement;
    // An absent value shows the blank choice, not a value the select does not have.
    expect(pending.selectedIndex).toBe(0);
    typeInto(pending, 'true', 'change');
    expect(session.value.value).toMatchObject({ pending: true });
    typeInto(pending, '', 'change');
    expect(session.value.value).toMatchObject({ pending: null });
    session.write(['pending'], true);
    await settled();
    expect(
      (controlOf(root, 'Pending') as HTMLSelectElement).selectedIndex,
    ).toBe(1);
    session.write(['pending'], null);
    await settled();
    expect((controlOf(root, 'Pending') as HTMLSelectElement).value).toBe('');
    expect(
      (controlOf(root, 'Pending') as HTMLSelectElement).selectedIndex,
    ).toBe(0);
    session.write(['pending'], true);
    await settled();
    session.write(['pending'], undefined);
    await settled();
    expect(
      (controlOf(root, 'Pending') as HTMLSelectElement).selectedIndex,
    ).toBe(0);
    typeInto(controlOf(root, 'Pending'), 'false', 'change');
    expect(session.value.value).toMatchObject({ pending: false });
    session.write(['pending'], false);
    await settled();
    expect((controlOf(root, 'Pending') as HTMLSelectElement).value).toBe(
      'false',
    );
  });

  it('shows the parse error of a file that does not parse, and edits nothing', async () => {
    const { root } = await formOf('blog/broken');
    expect(root.querySelector('section > p[role="alert"]')?.textContent).toBe(
      en.documentUnreadable('Unexpected token'),
    );
    expect(root.querySelector('p[role="note"]')).toBeNull();
    expect((controlOf(root, 'Title') as HTMLInputElement).disabled).toBe(true);
  });

  it('disables a field whose key the editor refuses, in the schema or in the other fields, and says why', async () => {
    const { root, session } = await formOf('reserved/x');
    for (const label of ['Constructor', 'toString']) {
      const control = controlOf(root, label) as HTMLInputElement;
      expect(control.disabled).toBe(true);
      expect(
        control.closest('.field')?.querySelector('.note')?.textContent,
      ).toBe(en.refusedKey);
    }
    expect((controlOf(root, 'Title') as HTMLInputElement).disabled).toBe(false);
    typeInto(controlOf(root, 'Constructor'), 'new');
    expect(session.value.value).toMatchObject({ constructor: 'c' });
  });

  it('marks no widget invalid when it has no error', async () => {
    const { root } = await formOf('blog/a');
    for (const label of ['Description', 'Image', 'Notes', 'Count'])
      expect(controlOf(root, label).getAttribute('aria-invalid')).toBeNull();
  });
});

/** The fieldset of the list whose legend starts with this label. */
function listOf(root: HTMLElement, label: string): HTMLFieldSetElement {
  const list = [...root.querySelectorAll('fieldset')].find((field) =>
    field.querySelector('legend')?.textContent?.startsWith(label),
  );
  if (list === undefined) throw new Error(`no list ${label}`);
  return list;
}

/** The details of the group whose summary starts with this label. */
function groupOf(root: HTMLElement, label: string): HTMLDetailsElement {
  const group = [...root.querySelectorAll('details')].find((item) =>
    item.querySelector('summary')?.textContent?.startsWith(label),
  );
  if (group === undefined) throw new Error(`no group ${label}`);
  return group;
}

/** The buttons of a list with this visible text, in row order. */
function buttonsOf(list: HTMLElement, name: string): HTMLButtonElement[] {
  return [...list.querySelectorAll('button')].filter(
    (button) => button.textContent === name,
  );
}

/** The value of a top-level key of the draft, as the session holds it now. */
function storedOf(session: DocumentSession, key: string): unknown {
  return (session.value.value as Record<string, unknown>)[key];
}

describe('DocumentForm: groups and lists, their notes, ids and rows (3.4b review)', () => {
  it('marks a required group with the required word, and notes its build-time field', async () => {
    const { root } = await formOf('shapes/a');
    expect(
      groupOf(root, 'Settings').querySelector('summary')?.textContent,
    ).toBe(`Settings ${en.requiredMark}`);
    expect(groupOf(root, 'Settings').querySelector('p.note')?.textContent).toBe(
      en.appliesAfterRebuild,
    );
    expect(groupOf(root, 'Settings').querySelector('p.error')).toBeNull();
  });

  it('shows the required message for an empty required group, and a 422 under a group that has a value', async () => {
    const empty = await formOf('shapes/empty');
    expect(
      groupOf(empty.root, 'Settings').querySelector('p.error')?.textContent,
    ).toBe(en.requiredField);
    const refused = await formOf('shapes/a', [
      { key: 'shapes/a', path: ['settings'], message: 'Group wrong' },
    ]);
    expect(
      groupOf(refused.root, 'Settings').querySelector('p.error')?.textContent,
    ).toBe('Group wrong');
  });

  it('renders the visible children of a group, with the ids and values of their keys', async () => {
    const { root } = await formOf('shapes/a');
    expect(groupOf(root, 'Settings').querySelectorAll('.field')).toHaveLength(
      2,
    );
    expect(root.querySelector('[id="field-settings-secret"]')).toBeNull();
    expect(
      (root.querySelector('[id="field-settings-name"]') as HTMLInputElement)
        .value,
    ).toBe('Bob');
    expect(
      (
        root.querySelector(
          '[id="field-settings-first%20name"]',
        ) as HTMLInputElement
      ).value,
    ).toBe('Ann');
  });

  it('disables the children of a group under a refused key, and says why', async () => {
    const { root } = await formOf('shapes/a');
    const group = groupOf(root, 'Constructor');
    expect(group.querySelector('p.note')?.textContent).toBe(en.refusedKey);
    expect((group.querySelector('input') as HTMLInputElement).disabled).toBe(
      true,
    );
  });

  it('marks a required list with the required word, and shows its note and a 422 under it', async () => {
    const { root } = await formOf('shapes/a');
    expect(listOf(root, 'Entries').querySelector('legend')?.textContent).toBe(
      `Entries ${en.requiredMark}`,
    );
    expect(listOf(root, 'Entries').querySelector('p.note')?.textContent).toBe(
      en.appliesAfterRebuild,
    );
    const refused = await formOf('shapes/a', [
      { key: 'shapes/a', path: ['entries'], message: 'List wrong' },
    ]);
    expect(
      listOf(refused.root, 'Entries').querySelector('p.error')?.textContent,
    ).toBe('List wrong');
  });

  it('shows the required message for an empty required list', async () => {
    const { root } = await formOf('shapes/empty');
    expect(listOf(root, 'Entries').querySelector('p.error')?.textContent).toBe(
      en.requiredField,
    );
  });

  it('gives each row the id of its index, and disables a list of a read-only collection', async () => {
    const { root } = await formOf('blog/a');
    expect(
      (root.querySelector('[id="field-items-1"]') as HTMLInputElement).value,
    ).toBe('second');
    const read = await formOf('fixtures/f');
    expect(listOf(read.root, 'Items').disabled).toBe(true);
  });

  it('shows no rows for a list the document lacks or has as null, and adds the empty item to it', async () => {
    const { root, session } = await formOf('shapes/empty');
    expect(listOf(root, 'Entries').querySelectorAll('input')).toHaveLength(0);
    buttonsOf(listOf(root, 'Entries'), 'Add item')[0]?.click();
    expect(storedOf(session, 'entries')).toStrictEqual(['']);
    buttonsOf(listOf(root, 'Numbers'), 'Add item')[0]?.click();
    expect(storedOf(session, 'numbers')).toStrictEqual([0]);
  });

  it.each<[string, string, unknown]>([
    ['entries', 'Entries', ['e1', 'e2', 'e3', '']],
    ['numbers', 'Numbers', [1, 0]],
    ['flags', 'Flags', [true, false]],
    ['choices', 'Choices', ['first', 'first']],
    ['objects', 'Objects', [{ name: 'x' }, {}]],
    ['unions', 'Unions', ['u', null]],
    ['grids', 'Grids', [[]]],
  ])(
    'adds a row to the list %s with the value its kind starts from',
    async (key, label, expected) => {
      const { root, session } = await formOf('shapes/a');
      buttonsOf(listOf(root, label), 'Add item')[0]?.click();
      expect(storedOf(session, key)).toStrictEqual(expected);
    },
  );

  it.each<[number, string[]]>([
    [0, ['e2', 'e3']],
    [1, ['e1', 'e3']],
    [2, ['e1', 'e2']],
  ])(
    'removes the row at position %i and keeps the others',
    async (index, expected) => {
      const { root, session } = await formOf('shapes/a');
      buttonsOf(listOf(root, 'Entries'), 'Remove')[index]?.click();
      expect(storedOf(session, 'entries')).toStrictEqual(expected);
    },
  );

  it('moves a row with its input, so the input node follows the row', async () => {
    const { root } = await formOf('blog/a');
    const items = listOf(root, 'Items');
    const [first, second] = items.querySelectorAll('input');
    buttonsOf(items, 'Move down')[0]?.click();
    await settled();
    const after = listOf(root, 'Items').querySelectorAll('input');
    expect(after[0]).toBe(second);
    expect(after[1]).toBe(first);
  });

  it('removes a row without re-keying the rows after it', async () => {
    const { root } = await formOf('blog/a');
    const items = listOf(root, 'Items');
    const [, second] = items.querySelectorAll('input');
    buttonsOf(items, 'Remove')[0]?.click();
    await settled();
    expect(listOf(root, 'Items').querySelectorAll('input')[0]).toBe(second);
  });

  it('adds a row without re-keying the rows before it', async () => {
    const { root } = await formOf('blog/a');
    const items = listOf(root, 'Items');
    const [first] = items.querySelectorAll('input');
    buttonsOf(items, 'Add item')[0]?.click();
    await settled();
    expect(listOf(root, 'Items').querySelectorAll('input')[0]).toBe(first);
  });

  it('names each row button by its row number, for a screen reader', async () => {
    const { root } = await formOf('shapes/a');
    const entries = listOf(root, 'Entries');
    const labelsOf = (name: string) =>
      buttonsOf(entries, name).map((button) =>
        button.getAttribute('aria-label'),
      );
    expect(labelsOf('Move up')).toStrictEqual([
      'Move item 1 up',
      'Move item 2 up',
      'Move item 3 up',
    ]);
    expect(labelsOf('Move down')).toStrictEqual([
      'Move item 1 down',
      'Move item 2 down',
      'Move item 3 down',
    ]);
    expect(labelsOf('Remove')).toStrictEqual([
      'Remove item 1',
      'Remove item 2',
      'Remove item 3',
    ]);
  });

  it('builds the next row on the stored value after the store ignored a write', async () => {
    const store = createDraftStore();
    let ignoring = true;
    const session = createDocumentSession({
      fetchImpl: fakeFetch(),
      store: {
        ...store,
        set: (documentKey, path, value) => {
          if (!ignoring) store.set(documentKey, path, value);
        },
      },
      changed: vi.fn(),
    });
    await session.open('blog/a');
    const root = document.createElement('div');
    render(
      <DocumentForm
        session={session}
        errors={[]}
        previewOrigin={PREVIEW}
        services={servicesStub()}
        strings={en}
      />,
      root,
    );
    const add = buttonsOf(listOf(root, 'Items'), 'Add item')[0];
    add?.click();
    ignoring = false;
    add?.click();
    await settled();
    expect(storedOf(session, 'items')).toStrictEqual(['first', 'second', '']);
    expect(listOf(root, 'Items').querySelectorAll('input')).toHaveLength(3);
  });

  it('writes nothing for a date text the date parser refuses', async () => {
    const { root, session } = await formOf('blog/a');
    const day = controlOf(root, 'Day') as HTMLInputElement;
    // happy-dom clears a date input's text that is not a date, so the test gives the input that text itself.
    Object.defineProperty(day, 'value', {
      value: '2026-01',
      configurable: true,
    });
    const before = session.value.value;
    day.dispatchEvent(new Event('change'));
    expect(session.value.value).toBe(before);
  });
});

describe('DocumentForm: the remaining 3.4b survivors (3.4b review 2)', () => {
  it('shows a note on a group or a list only when the field has one', async () => {
    const shapes = await formOf('shapes/a');
    expect(groupOf(shapes.root, 'Box').querySelector('p.note')).toBeNull();
    expect(listOf(shapes.root, 'Numbers').querySelector('p.note')).toBeNull();
    const empty = await formOf('shapes/empty');
    expect(groupOf(empty.root, 'Settings').querySelector('p.note')).toBeNull();
    expect(listOf(empty.root, 'Entries').querySelector('p.note')).toBeNull();
  });

  it('disables a group child under a refused key, and keeps a child of an editable group enabled', async () => {
    const { root } = await formOf('shapes/a');
    expect(
      (groupOf(root, 'Constructor').querySelector('input') as HTMLInputElement)
        .disabled,
    ).toBe(true);
    expect(
      (root.querySelector('[id="field-settings-name"]') as HTMLInputElement)
        .disabled,
    ).toBe(false);
  });

  it('disables a list under a refused key, and keeps a list of an editable document enabled', async () => {
    const { root } = await formOf('shapes/a');
    expect(listOf(root, 'ToString').disabled).toBe(true);
    expect(listOf(root, 'ToString').querySelector('p.note')?.textContent).toBe(
      en.refusedKey,
    );
    expect(listOf(root, 'Entries').disabled).toBe(false);
  });

  it('keeps the other fields when a group child is written, also when two writes come in the same tick', async () => {
    const { root, session } = await formOf('shapes/a');
    typeInto(
      root.querySelector('[id="field-box-label"]') as HTMLElement,
      'New',
    );
    const tags = listOf(root, 'Tags');
    buttonsOf(tags, 'Add item')[0]?.click();
    buttonsOf(listOf(root, 'Tags'), 'Add item')[0]?.click();
    expect(storedOf(session, 'box')).toStrictEqual({
      label: 'New',
      tags: ['t1', '', ''],
      inner: { a: 'x', b: 'y' },
    });
  });

  it('keeps the first of two writes to a nested group made in the same tick', async () => {
    const { root, session } = await formOf('shapes/a');
    typeInto(controlOf(root, 'A'), 'one');
    typeInto(controlOf(root, 'B'), 'two');
    expect(storedOf(session, 'box')).toStrictEqual({
      label: 'L',
      tags: ['t1'],
      inner: { a: 'one', b: 'two' },
    });
  });

  it('keeps the other rows, and the first of two writes to a row made in the same tick', async () => {
    const { root, session } = await formOf('shapes/a');
    const inputs = () => listOf(root, 'People').querySelectorAll('input');
    typeInto(inputs()[0] as HTMLElement, 'A');
    typeInto(inputs()[1] as HTMLElement, 'B');
    buttonsOf(listOf(root, 'People'), 'Add item')[0]?.click();
    await settled();
    typeInto(inputs()[2] as HTMLElement, 'C');
    expect(storedOf(session, 'people')).toStrictEqual([
      { first: 'A', last: 'B' },
      { first: 'C' },
    ]);
  });

  it('keeps the title and the body when each of them is edited', async () => {
    const { root, session } = await formOf('blog/md');
    typeInto(controlOf(root, 'Title'), 'New');
    typeInto(
      root.querySelector('textarea[id="field-%23body"]') as HTMLElement,
      'Changed',
    );
    expect(session.value.value).toStrictEqual({
      data: { title: 'New' },
      body: 'Changed',
    });
  });

  it('keeps the rows and their input nodes after two additions, and removes the row it was asked to', async () => {
    const { root } = await formOf('blog/a');
    buttonsOf(listOf(root, 'Items'), 'Add item')[0]?.click();
    await settled();
    const [first, second, third] = listOf(root, 'Items').querySelectorAll(
      'input',
    );
    buttonsOf(listOf(root, 'Items'), 'Add item')[0]?.click();
    await settled();
    const nodes = listOf(root, 'Items').querySelectorAll('input');
    expect(nodes).toHaveLength(4);
    expect(nodes[0]).toBe(first);
    expect(nodes[1]).toBe(second);
    expect(nodes[2]).toBe(third);
    buttonsOf(listOf(root, 'Items'), 'Remove')[2]?.click();
    await settled();
    const left = listOf(root, 'Items').querySelectorAll('input');
    expect(left).toHaveLength(3);
    expect(left[0]).toBe(first);
    expect(left[1]).toBe(second);
    expect(left[2]).toBe(nodes[3]);
  });

  it('keeps the input of each remaining row after a removal that follows a write the store ignored', async () => {
    const store = createDraftStore();
    let ignoring = true;
    const session = createDocumentSession({
      fetchImpl: fakeFetch(),
      store: {
        ...store,
        set: (documentKey, path, value) => {
          if (!ignoring) store.set(documentKey, path, value);
        },
      },
      changed: vi.fn(),
    });
    await session.open('blog/a');
    const root = document.createElement('div');
    render(
      <DocumentForm
        session={session}
        errors={[]}
        previewOrigin={PREVIEW}
        services={servicesStub()}
        strings={en}
      />,
      root,
    );
    buttonsOf(listOf(root, 'Items'), 'Remove')[0]?.click();
    ignoring = false;
    buttonsOf(listOf(root, 'Items'), 'Add item')[0]?.click();
    await settled();
    const nodes = [...listOf(root, 'Items').querySelectorAll('input')];
    expect(nodes).toHaveLength(3);
    buttonsOf(listOf(root, 'Items'), 'Remove')[1]?.click();
    await settled();
    const after = listOf(root, 'Items').querySelectorAll('input');
    expect(storedOf(session, 'items')).toStrictEqual(['first', '']);
    expect(after).toHaveLength(2);
    expect(after[0]).toBe(nodes[0]);
    expect(after[1]).toBe(nodes[2]);
  });

  it('keeps the input of each row after two additions to a list of three, and after moving the third row down', async () => {
    const { root, session } = await formOf('shapes/a');
    const rows = () => [...listOf(root, 'Entries').querySelectorAll('input')];
    const first = rows();
    expect(first).toHaveLength(3);
    buttonsOf(listOf(root, 'Entries'), 'Add item')[0]?.click();
    await settled();
    buttonsOf(listOf(root, 'Entries'), 'Add item')[0]?.click();
    await settled();
    const grown = rows();
    expect(grown).toHaveLength(5);
    expect(grown[0]).toBe(first[0]);
    expect(grown[1]).toBe(first[1]);
    expect(grown[2]).toBe(first[2]);
    buttonsOf(listOf(root, 'Entries'), 'Move down')[2]?.click();
    await settled();
    const moved = rows();
    expect(moved).toHaveLength(5);
    expect(moved[0]).toBe(grown[0]);
    expect(moved[1]).toBe(grown[1]);
    expect(moved[2]).toBe(grown[3]);
    expect(moved[3]).toBe(grown[2]);
    expect(moved[4]).toBe(grown[4]);
    expect(storedOf(session, 'entries')).toStrictEqual([
      'e1',
      'e2',
      '',
      'e3',
      '',
    ]);
  });

  it('keeps the input of each earlier row when a row without a key gets one, and after moving the third row down', async () => {
    const { root, session } = await formOf('shapes/a');
    // The list grows outside the form, so its fourth row has no key until the next add gives it one.
    session.write(['entries'], ['e1', 'e2', 'e3', 'e4']);
    await settled();
    const rows = () => [...listOf(root, 'Entries').querySelectorAll('input')];
    const before = rows();
    expect(before).toHaveLength(4);
    buttonsOf(listOf(root, 'Entries'), 'Add item')[0]?.click();
    await settled();
    const grown = rows();
    expect(grown).toHaveLength(5);
    expect(grown[0]).toBe(before[0]);
    expect(grown[1]).toBe(before[1]);
    expect(grown[2]).toBe(before[2]);
    buttonsOf(listOf(root, 'Entries'), 'Move down')[2]?.click();
    await settled();
    const moved = rows();
    expect(moved).toHaveLength(5);
    expect(moved[0]).toBe(grown[0]);
    expect(moved[1]).toBe(grown[1]);
    expect(moved[2]).toBe(grown[3]);
    expect(moved[3]).toBe(grown[2]);
    expect(moved[4]).toBe(grown[4]);
    expect(storedOf(session, 'entries')).toStrictEqual([
      'e1',
      'e2',
      'e4',
      'e3',
      '',
    ]);
  });

  it('moves a row up with its input, so the input node follows the row', async () => {
    const { root } = await formOf('blog/a');
    const [first, second] = listOf(root, 'Items').querySelectorAll('input');
    buttonsOf(listOf(root, 'Items'), 'Move up')[1]?.click();
    await settled();
    const after = listOf(root, 'Items').querySelectorAll('input');
    expect(after[0]).toBe(second);
    expect(after[1]).toBe(first);
  });
});

/** The buttons of a list's own rows: a list inside one of its blocks has buttons of its own, which are not counted here. */
function ownButtonsOf(list: HTMLElement, name: string): HTMLButtonElement[] {
  return buttonsOf(list, name).filter(
    (button) => button.closest('fieldset') === list,
  );
}

/** The block of a union row whose type is this: its fieldset, named by its legend. */
function blockOf(root: HTMLElement, type: string): HTMLFieldSetElement {
  const block = [...root.querySelectorAll('fieldset')].find(
    (field) => field.querySelector('legend')?.textContent === `Block: ${type}`,
  );
  if (block === undefined) throw new Error(`no block ${type}`);
  return block;
}

describe('DocumentForm: blocks of a union (WORKPLAN 3.4c)', () => {
  it('adds a block of a branch by its type, with its type and required fields, and removes a block', async () => {
    const { root, session } = await formOf('shapes/blocks');
    const variants = listOf(root, 'Variants');
    expect(ownButtonsOf(variants, 'Add item')).toHaveLength(0);
    buttonsOf(variants, 'Add text block')[0]?.click();
    await settled();
    expect(storedOf(session, 'variants')).toStrictEqual([
      { type: 'text', text: 'hi', tags: ['a'] },
      { type: 'count', count: 3 },
      { type: 'text', text: '' },
    ]);
    buttonsOf(variants, 'Add count block')[0]?.click();
    await settled();
    expect(storedOf(session, 'variants')).toStrictEqual([
      { type: 'text', text: 'hi', tags: ['a'] },
      { type: 'count', count: 3 },
      { type: 'text', text: '' },
      { type: 'count', count: 0 },
    ]);
    ownButtonsOf(variants, 'Remove')[0]?.click();
    await settled();
    expect(storedOf(session, 'variants')).toStrictEqual([
      { type: 'count', count: 3 },
      { type: 'text', text: '' },
      { type: 'count', count: 0 },
    ]);
  });

  it('focuses the first empty required field of a new block (WORKPLAN 3.4f)', async () => {
    const { root } = await formOf('shapes/blocks');
    document.body.append(root);
    try {
      const variants = listOf(root, 'Variants');
      buttonsOf(variants, 'Add text block')[0]?.click();
      // The new block is the third row: its required text is empty, so its control takes the focus after the render.
      await vi.waitFor(() =>
        expect(document.activeElement?.id).toBe('field-variants-2-text'),
      );
    } finally {
      root.remove();
    }
  });

  it('a refused add asks for no focus, so a longer list that comes later takes none (WORKPLAN 3.4f review)', async () => {
    const { root, session } = await formOf('shapes/blocks');
    // The same form, over a session that refuses every write: the add is not written, and the list stays as it was.
    const refusing: typeof session = { ...session, write: () => false };
    const refused = document.createElement('div');
    render(
      <DocumentForm
        session={refusing}
        errors={[]}
        previewOrigin={undefined}
        services={servicesStub()}
        strings={en}
      />,
      refused,
    );
    document.body.append(refused, root);
    try {
      buttonsOf(listOf(refused, 'Variants'), 'Add text block')[0]?.click();
      await settled();
      expect(storedOf(session, 'variants')).toHaveLength(2);
      // A longer list then arrives from the session: its new third row is not focused.
      session.write(
        ['variants'],
        [
          ...(storedOf(session, 'variants') as unknown[]),
          { type: 'text', text: '' },
        ],
      );
      await settled();
      await settled();
      expect(document.activeElement?.id).not.toBe('field-variants-2-text');
    } finally {
      refused.remove();
      root.remove();
    }
  });

  it('an add undone before its render asks for no focus, so a later longer list takes none (WORKPLAN 3.4f review)', async () => {
    const { root, session } = await formOf('shapes/blocks');
    document.body.append(root);
    try {
      const before = storedOf(session, 'variants') as unknown[];
      buttonsOf(listOf(root, 'Variants'), 'Add text block')[0]?.click();
      // Undone at once, before the form renders: the list is what it was.
      session.write(['variants'], before);
      await settled();
      session.write(['variants'], [...before, { type: 'text', text: '' }]);
      await settled();
      await settled();
      expect(document.activeElement?.id).not.toBe('field-variants-2-text');
    } finally {
      root.remove();
    }
  });

  it('a focus target that is not in the document takes no focus, and the request ends there (WORKPLAN 3.4f review)', async () => {
    // The form is not in the document when the block is added: its target cannot be found.
    const { root, session } = await formOf('shapes/blocks');
    buttonsOf(listOf(root, 'Variants'), 'Add text block')[0]?.click();
    await settled();
    expect(storedOf(session, 'variants')).toHaveLength(3);
    // The form renders, and its effects run, while it is still out of the document.
    await new Promise((resolve) => setTimeout(resolve, 100));
    document.body.append(root);
    try {
      session.write(
        ['variants'],
        [
          ...(storedOf(session, 'variants') as unknown[]),
          { type: 'text', text: '' },
        ],
      );
      await settled();
      await settled();
      expect(document.activeElement?.id).not.toBe('field-variants-2-text');
      expect(document.activeElement?.id).not.toBe('field-variants-3-text');
    } finally {
      root.remove();
    }
  });

  it('after the focus has moved, a later longer list does not move it again', async () => {
    const { root, session } = await formOf('shapes/blocks');
    document.body.append(root);
    try {
      buttonsOf(listOf(root, 'Variants'), 'Add text block')[0]?.click();
      await vi.waitFor(() =>
        expect(document.activeElement?.id).toBe('field-variants-2-text'),
      );
      (document.activeElement as HTMLElement).blur();
      session.write(
        ['variants'],
        [
          ...(storedOf(session, 'variants') as unknown[]),
          { type: 'text', text: '' },
        ],
      );
      await settled();
      await settled();
      expect(document.activeElement?.id).not.toBe('field-variants-3-text');
    } finally {
      root.remove();
    }
  });

  it('focuses the first empty required field of a new block in a list whose key needs encoding (WORKPLAN 3.4f review)', async () => {
    const { root } = await formOf('shapes/encoded');
    document.body.append(root);
    try {
      buttonsOf(listOf(root, 'Blocks@home'), 'Add text block')[0]?.click();
      // The list's id is encoded once (`blocks%40home`), and its new row (1) and the field (text) are encoded in turn.
      await vi.waitFor(() =>
        expect(document.activeElement?.id).toBe('field-blocks%40home-1-text'),
      );
    } finally {
      root.remove();
    }
  });

  it('shows the fields of a block by its type, without the type, and writes an edit to that block', async () => {
    const { root, session } = await formOf('shapes/blocks');
    const blocks = [...root.querySelectorAll('legend')]
      .map((legend) => legend.textContent)
      .filter((text) => text?.startsWith('Block: '));
    expect(blocks).toStrictEqual([
      'Block: text',
      'Block: count',
      'Block: pair',
    ]);
    expect(
      [...root.querySelectorAll('.field .label')].map(
        (label) => label.firstChild?.textContent,
      ),
    ).not.toContain('Type');
    expect(blockOf(root, 'text').querySelector('p.note')).toBeNull();
    expect(controlOf(blockOf(root, 'text'), 'Text').id).toBe(
      'field-variants-0-text',
    );
    expect((controlOf(root, 'Count') as HTMLInputElement).value).toBe('3');
    typeInto(controlOf(root, 'Text'), 'changed');
    await settled();
    expect(session.value.value).toMatchObject({
      variants: [
        { type: 'text', text: 'changed', tags: ['a'] },
        { type: 'count', count: 3 },
      ],
    });
  });

  it('edits a block that names no branch as json, with the note of 5.3, and shows it as a block once its type fits', async () => {
    const { root, session } = await formOf('shapes/odd');
    const variants = listOf(root, 'Variants');
    expect(
      [...variants.querySelectorAll('p.note')].map((note) => note.textContent),
    ).toStrictEqual([en.valueMismatch, en.valueMismatch]);
    const texts = [
      ...variants.querySelectorAll<HTMLTextAreaElement>('textarea.json'),
    ];
    expect(texts.map((text) => text.value)).toStrictEqual([
      '{\n  "type": "quote"\n}',
      'null',
      '"plain"',
    ]);
    const quote = texts[0];
    if (quote === undefined) throw new Error('json item missing');
    typeInto(quote, '{"type":"count","count":5}');
    await settled();
    expect(storedOf(session, 'variants')).toStrictEqual([
      { type: 'count', count: 5 },
      null,
      'plain',
    ]);
    expect(blockOf(root, 'count').querySelector('input')?.value).toBe('5');
  });

  it('disables the fields of a block under a refused key and says why, and every block of a read-only document', async () => {
    const { root } = await formOf('shapes/blocks');
    const pair = blockOf(root, 'pair');
    expect((controlOf(pair, 'ToString') as HTMLInputElement).disabled).toBe(
      true,
    );
    expect(pair.querySelector('p.note')?.textContent).toBe(en.refusedKey);
    expect(
      (controlOf(blockOf(root, 'text'), 'Text') as HTMLInputElement).disabled,
    ).toBe(false);
    const locked = await formOf('shapes/locked');
    expect(
      (controlOf(blockOf(locked.root, 'text'), 'Text') as HTMLInputElement)
        .disabled,
    ).toBe(true);
  });

  it('writes an edit of a list inside a block to that block, and keeps the items the block has', async () => {
    const { root, session } = await formOf('shapes/blocks');
    buttonsOf(listOf(blockOf(root, 'text'), 'Tags'), 'Add item')[0]?.click();
    await settled();
    expect(storedOf(session, 'variants')).toStrictEqual([
      { type: 'text', text: 'hi', tags: ['a', ''] },
      { type: 'count', count: 3 },
    ]);
  });

  it('renders a group whose value has a key named undefined, with the value of its own fields', async () => {
    const { root } = await formOf('shapes/keys');
    expect((controlOf(root, 'Name') as HTMLInputElement).value).toBe('Bob');
  });

  it('shows the note of a block inside its block, when its list is read at build time', async () => {
    const { root } = await formOf('shapes/built');
    const block = blockOf(root, 'text');
    expect(
      [...block.children].find((child) => child.matches('p.note'))?.textContent,
    ).toBe(en.appliesAfterRebuild);
  });

  it('shows a union field with no value as an empty json field, with no note', async () => {
    const { root } = await formOf('shapes/empty');
    const hero = [...root.querySelectorAll('.field')].find(
      (field) =>
        field.querySelector('.label')?.firstChild?.textContent === 'Hero',
    );
    expect(hero?.querySelector('textarea')?.value).toBe('');
    expect(hero?.querySelector('p.note')).toBeNull();
  });
});

describe('DocumentForm: image marks of a render (3.5d)', () => {
  /** The form of blog/a with this image path, under the image state of a render. */
  async function markedFormOf(image: string, images: ImageState) {
    const store = createDraftStore();
    const session = createDocumentSession({
      fetchImpl: fakeFetch(),
      store,
      changed: vi.fn(),
    });
    await session.open('blog/a');
    session.write(['image'], image);
    const root = document.createElement('div');
    render(
      <DocumentForm
        session={session}
        errors={[]}
        images={images}
        previewOrigin={undefined}
        services={servicesStub()}
        strings={en}
      />,
      root,
    );
    await settled();
    return root;
  }

  /** The note beside the field with this label text, or undefined when the field has none. */
  function noteOf(root: HTMLElement, label: string): string | undefined {
    const field = [...root.querySelectorAll<HTMLElement>('.field')].find(
      (item) => item.querySelector('.label')?.firstChild?.textContent === label,
    );
    return field?.querySelector('.note')?.textContent ?? undefined;
  }

  const placeholders = (srcs: string[]): ImageState => ({
    kind: 'placeholder',
    documents: ['blog/a'],
    srcs,
  });

  it('marks the image field whose value is the placeholder src exactly', async () => {
    const root = await markedFormOf(
      '/images/missing.png',
      placeholders(['/images/missing.png']),
    );
    expect(noteOf(root, 'Image')).toBe('image missing, placeholder shown');
  });

  it('does not mark an image field that differs from the src, or a plain string equal to it', async () => {
    const root = await markedFormOf(
      '/images/missing.jpg',
      placeholders(['/images/missing.png']),
    );
    expect(noteOf(root, 'Image')).toBeUndefined();
    const titled = await markedFormOf(
      '/images/missing.png',
      placeholders(['/images/missing.png']),
    );
    expect(noteOf(titled, 'Title')).toBeUndefined();
  });

  it('marks an empty image field when the render used an empty src', async () => {
    const root = await markedFormOf('', placeholders(['']));
    expect(noteOf(root, 'Image')).toBe('image missing, placeholder shown');
  });

  it('marks nothing for a document the render did not read', async () => {
    const root = await markedFormOf('/images/missing.png', {
      kind: 'placeholder',
      documents: ['blog/other'],
      srcs: ['/images/missing.png'],
    });
    expect(noteOf(root, 'Image')).toBeUndefined();
  });
});
