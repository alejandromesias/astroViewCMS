// @vitest-environment happy-dom
import type { DocumentListBody } from 'cms-contract';
import { render } from 'preact';
import { describe, expect, it, vi } from 'vitest';
import type { ApiResult } from '../../api/api.ts';
import { en } from '../../strings/en.ts';
import type { FieldProps, FieldServices } from './field-props.ts';
import { ReferenceField } from './reference-field.tsx';

/** The answer of GET /api/documents?collection=authors: two authors and one that cannot be read. */
const AUTHORS: DocumentListBody = {
  documents: [
    {
      key: 'authors/ana-torres',
      revision: 'r1',
      format: 'json',
      editable: true,
      buildTime: false,
      title: 'Ana Torres',
    },
    {
      key: 'authors/lena-fischer',
      revision: 'r2',
      format: 'json',
      editable: true,
      buildTime: false,
      title: 'Lena Fischer',
    },
    {
      key: 'authors/broken',
      revision: null,
      format: 'json',
      editable: true,
      buildTime: false,
      title: 'Broken',
      error: true,
    },
  ],
};

/** The props of a reference field, with what the test gives. */
function propsOf(
  overrides: Partial<FieldProps> & Pick<FieldProps, 'services'>,
): FieldProps {
  return {
    id: 'field-author',
    label: 'Author',
    value: undefined,
    required: false,
    nullable: false,
    disabled: false,
    note: undefined,
    error: undefined,
    options: [],
    dateTime: false,
    collection: 'authors',
    thumbnail: undefined,
    strings: en,
    onChange: () => undefined,
    ...overrides,
  };
}

/** Services whose list is `list`; an image field is not used here. */
function servicesWith(
  list: (collection: string) => Promise<ApiResult<DocumentListBody>>,
): FieldServices {
  return {
    uploadImage: () => Promise.reject(new Error('not used')),
    listCollection: list,
  };
}

/** A list that answers with the authors. */
const listing = () =>
  Promise.resolve<ApiResult<DocumentListBody>>({ ok: true, body: AUTHORS });

/** The select of the field, and the text of each of its options. */
function selectOf(root: HTMLElement) {
  const select = root.querySelector<HTMLSelectElement>('select');
  if (select === null) throw new Error('no select');
  return {
    select,
    labels: [...select.options].map((option) => option.textContent),
  };
}

/** Chooses an option of the select, as the browser does, and sends its change event. */
function choose(select: HTMLSelectElement, value: string): void {
  select.value = value;
  select.dispatchEvent(new Event('change'));
}

/** Renders the field into a detached element and returns it. */
function mount(props: FieldProps): HTMLElement {
  const root = document.createElement('div');
  render(<ReferenceField {...props} />, root);
  return root;
}

describe('ReferenceField: the reference widget (PHASE-3-DESIGN 5.2, WORKPLAN 3.4d)', () => {
  it('lists the documents of its collection by display name, with their ids as values', async () => {
    const list = vi.fn(listing);
    const root = mount(
      propsOf({ value: 'lena-fischer', services: servicesWith(list) }),
    );
    await vi.waitFor(() =>
      expect(selectOf(root).labels).toEqual(['Ana Torres', 'Lena Fischer']),
    );
    expect(list).toHaveBeenCalledWith('authors');
    expect(selectOf(root).select.value).toBe('lena-fischer');
  });

  it('shows a value that is not among the choices by its id', async () => {
    const root = mount(
      propsOf({ value: 'gone', services: servicesWith(listing) }),
    );
    expect(selectOf(root).labels).toEqual(['gone']);
    await vi.waitFor(() =>
      expect(selectOf(root).labels).toEqual([
        'gone',
        'Ana Torres',
        'Lena Fischer',
      ]),
    );
  });

  it('writes the id of the chosen document', async () => {
    const onChange = vi.fn();
    const root = mount(
      propsOf({
        value: 'ana-torres',
        onChange,
        services: servicesWith(listing),
      }),
    );
    await vi.waitFor(() => expect(selectOf(root).labels).toHaveLength(2));
    choose(selectOf(root).select, 'lena-fischer');
    expect(onChange).toHaveBeenLastCalledWith('lena-fischer');
  });

  it('offers a clear choice for a nullable reference, which writes null', async () => {
    const onChange = vi.fn();
    const root = mount(
      propsOf({
        value: 'ana-torres',
        nullable: true,
        onChange,
        services: servicesWith(listing),
      }),
    );
    expect(selectOf(root).labels[0]).toBe(en.clearChoice);
    await vi.waitFor(() => expect(selectOf(root).labels).toHaveLength(3));
    choose(selectOf(root).select, '');
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it('shows a blank choice for an empty reference that is not nullable, so the select matches the draft', async () => {
    const root = mount(propsOf({ services: servicesWith(listing) }));
    expect(selectOf(root).labels).toEqual(['']);
    await vi.waitFor(() =>
      expect(selectOf(root).labels).toEqual(['', 'Ana Torres', 'Lena Fischer']),
    );
    expect(selectOf(root).select.value).toBe('');
  });

  it('says why the choices could not be read', async () => {
    const root = mount(
      propsOf({
        services: servicesWith(() =>
          Promise.resolve<ApiResult<DocumentListBody>>({
            ok: false,
            failure: { kind: 'network', status: 0, text: 'offline' },
          }),
        ),
      }),
    );
    await vi.waitFor(() =>
      expect(root.querySelector('p.error')?.textContent).toBe(
        'The choices could not be loaded: offline',
      ),
    );
  });

  it('asks for no choices when the field names no collection', async () => {
    const list = vi.fn(listing);
    mount(propsOf({ collection: undefined, services: servicesWith(list) }));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(list).not.toHaveBeenCalled();
  });

  it('drops the answer for a collection the field no longer shows', async () => {
    const answers: Array<(answer: ApiResult<DocumentListBody>) => void> = [];
    const services = servicesWith(
      () =>
        new Promise<ApiResult<DocumentListBody>>((resolve) => {
          answers.push(resolve);
        }),
    );
    const root = document.createElement('div');
    render(<ReferenceField {...propsOf({ services })} />, root);
    await vi.waitFor(() => expect(answers).toHaveLength(1));
    render(
      <ReferenceField {...propsOf({ services, collection: 'blog' })} />,
      root,
    );
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers[0]?.({ ok: true, body: AUTHORS });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(selectOf(root).labels).toEqual(['']);
  });

  it('shows the id of a reference held as an object, and its name once listed', async () => {
    const root = mount(
      propsOf({
        value: { id: 'lena-fischer' },
        services: servicesWith(listing),
      }),
    );
    expect(selectOf(root).labels).toEqual(['lena-fischer']);
    expect(selectOf(root).select.value).toBe('lena-fischer');
    await vi.waitFor(() =>
      expect(selectOf(root).labels).toEqual(['Ana Torres', 'Lena Fischer']),
    );
    expect(selectOf(root).select.value).toBe('lena-fischer');
  });

  it('shows no choice for a value that holds no id', async () => {
    const root = mount(
      propsOf({ value: { name: 'Lena' }, services: servicesWith(listing) }),
    );
    expect(selectOf(root).labels).toEqual(['']);
    await vi.waitFor(() =>
      expect(selectOf(root).labels).toEqual(['', 'Ana Torres', 'Lena Fischer']),
    );
  });

  it('shows no choice of the earlier collection once the field names another one', async () => {
    const list = (collection: string) =>
      collection === 'authors'
        ? listing()
        : new Promise<ApiResult<DocumentListBody>>(() => undefined);
    const root = document.createElement('div');
    render(
      <ReferenceField {...propsOf({ services: servicesWith(list) })} />,
      root,
    );
    await vi.waitFor(() =>
      expect(selectOf(root).labels).toEqual(['', 'Ana Torres', 'Lena Fischer']),
    );
    render(
      <ReferenceField
        {...propsOf({ collection: 'blog', services: servicesWith(list) })}
      />,
      root,
    );
    // The blog's list is still on its way: the authors are not offered for it.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(selectOf(root).labels).toEqual(['']);
  });

  it('shows no choice of the earlier list after a failed read, and the reason', async () => {
    const root = document.createElement('div');
    render(
      <ReferenceField {...propsOf({ services: servicesWith(listing) })} />,
      root,
    );
    await vi.waitFor(() => expect(selectOf(root).labels).toHaveLength(3));
    render(
      <ReferenceField
        {...propsOf({
          value: 'ana-torres',
          services: servicesWith(() =>
            Promise.resolve<ApiResult<DocumentListBody>>({
              ok: false,
              failure: { kind: 'network', status: 0, text: 'offline' },
            }),
          ),
        })}
      />,
      root,
    );
    await vi.waitFor(() =>
      expect(root.querySelector('p.error')?.textContent).toBe(
        'The choices could not be loaded: offline',
      ),
    );
    expect(selectOf(root).labels).toEqual(['ana-torres']);
  });
});
