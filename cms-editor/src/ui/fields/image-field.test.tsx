// @vitest-environment happy-dom

import type { MediaBody } from 'cms-contract';
import { render } from 'preact';
import { describe, expect, it, vi } from 'vitest';
import type { ApiResult } from '../../api/api.ts';
import { en } from '../../strings/en.ts';
import type { FieldProps, FieldServices } from './field-props.ts';
import { ImageField } from './image-field.tsx';

const MEDIA: MediaBody = {
  id: 'abc',
  url: 'http://cms.localhost:4400/media/staging/abc.png',
  width: 1,
  height: 1,
  format: 'png',
};

/** The props of an image field, with what the test gives; the services are fakes. */
function propsOf(
  overrides: Partial<FieldProps> & Pick<FieldProps, 'services'>,
): FieldProps {
  return {
    id: 'field-avatar',
    label: 'Avatar',
    value: undefined,
    required: false,
    nullable: false,
    disabled: false,
    note: undefined,
    error: undefined,
    options: [],
    dateTime: false,
    collection: undefined,
    thumbnail: undefined,
    strings: en,
    onChange: () => undefined,
    ...overrides,
  };
}

/** A services object whose upload is `upload`; the list is not used by an image field. */
function servicesWith(
  upload: (file: Blob) => Promise<ApiResult<MediaBody>>,
): FieldServices {
  return {
    uploadImage: upload,
    listCollection: () => Promise.reject(new Error('not used')),
  };
}

/** Renders the field into a detached element and returns it. */
function mount(props: FieldProps): HTMLElement {
  const root = document.createElement('div');
  render(<ImageField {...props} />, root);
  return root;
}

/** Lets Preact render what the last change put on the page. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Chooses a file in the field's file input, as the browser does, and sends its change event. */
function choose(root: HTMLElement, file: File): void {
  const input = root.querySelector<HTMLInputElement>('input[type="file"]');
  if (input === null) throw new Error('no file input');
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  input.dispatchEvent(new Event('change'));
}

describe('ImageField: the image widget (PHASE-3-DESIGN 5.2, WORKPLAN 3.4d)', () => {
  it('shows the thumbnail of the value and the value as text', () => {
    const root = mount(
      propsOf({
        value: '/images/a.png',
        thumbnail: 'http://preview.localhost:4401/images/a.png',
        services: servicesWith(() => Promise.reject(new Error('unused'))),
      }),
    );
    const thumbnail = root.querySelector<HTMLImageElement>('img.thumbnail');
    expect(thumbnail?.getAttribute('src')).toBe(
      'http://preview.localhost:4401/images/a.png',
    );
    expect(thumbnail?.getAttribute('alt')).toBe('Thumbnail of /images/a.png');
    expect(root.querySelector('p.value')?.textContent).toBe('/images/a.png');
  });

  it('shows the file not found hint when the thumbnail fails, and a new value clears it', async () => {
    const missing = 'http://preview.localhost:4401/images/missing.png';
    const root = mount(
      propsOf({
        value: '/images/missing.png',
        thumbnail: missing,
        services: servicesWith(() => Promise.reject(new Error('unused'))),
      }),
    );
    root.querySelector('img.thumbnail')?.dispatchEvent(new Event('error'));
    await settled();
    expect(root.querySelector('p.hint')?.textContent).toBe('file not found');

    render(
      <ImageField
        {...propsOf({
          value: '/images/a.png',
          thumbnail: 'http://preview.localhost:4401/images/a.png',
          services: servicesWith(() => Promise.reject(new Error('unused'))),
        })}
      />,
      root,
    );
    await settled();
    expect(root.querySelector('p.hint')).toBeNull();
  });

  it('shows no thumbnail and no value text for an empty field', () => {
    const root = mount(
      propsOf({ services: servicesWith(() => Promise.reject(new Error('x'))) }),
    );
    expect(root.querySelector('img.thumbnail')).toBeNull();
    expect(root.querySelector('p.value')).toBeNull();
  });

  it('uploads the chosen file and writes the URL of its answer to the field', async () => {
    const upload = vi.fn(() =>
      Promise.resolve({ ok: true as const, body: MEDIA }),
    );
    const onChange = vi.fn();
    const root = mount(propsOf({ services: servicesWith(upload), onChange }));
    const file = new File(['png'], 'a.png', { type: 'image/png' });
    choose(root, file);
    await settled();
    expect(upload).toHaveBeenCalledWith(file);
    expect(onChange).toHaveBeenCalledWith(MEDIA.url);
  });

  it('says that the upload is running, and disables the file input meanwhile', async () => {
    let finish: (answer: ApiResult<MediaBody>) => void = () => undefined;
    const pending = new Promise<ApiResult<MediaBody>>((resolve) => {
      finish = resolve;
    });
    const root = mount(propsOf({ services: servicesWith(() => pending) }));
    choose(root, new File(['png'], 'a.png', { type: 'image/png' }));
    await settled();
    expect(root.querySelector('[role="status"]')?.textContent).toBe(
      'Uploading the image…',
    );
    expect(
      root.querySelector<HTMLInputElement>('input[type="file"]')?.disabled,
    ).toBe(true);
    finish({ ok: true, body: MEDIA });
    await settled();
    expect(root.querySelector('[role="status"]')).toBeNull();
    expect(
      root.querySelector<HTMLInputElement>('input[type="file"]')?.disabled,
    ).toBe(false);
  });

  it('shows the reason an upload failed, and writes nothing', async () => {
    const onChange = vi.fn();
    const root = mount(
      propsOf({
        onChange,
        services: servicesWith(() =>
          Promise.resolve<ApiResult<MediaBody>>({
            ok: false,
            failure: {
              kind: 'http',
              status: 413,
              text: 'Image must be between 1 byte and 10 MB',
            },
          }),
        ),
      }),
    );
    choose(root, new File(['png'], 'a.png', { type: 'image/png' }));
    await settled();
    expect(onChange).not.toHaveBeenCalled();
    expect(root.querySelector('p.error')?.textContent).toBe(
      'The image was not uploaded: Image must be between 1 byte and 10 MB',
    );
  });

  it('writes null when it clears a nullable image, and an empty text when it does not', () => {
    const onChange = vi.fn();
    const nullable = mount(
      propsOf({
        value: '/images/a.png',
        nullable: true,
        onChange,
        services: servicesWith(() => Promise.reject(new Error('x'))),
      }),
    );
    nullable
      .querySelector<HTMLButtonElement>('button')
      ?.dispatchEvent(new Event('click'));
    expect(onChange).toHaveBeenLastCalledWith(null);

    const plain = mount(
      propsOf({
        value: '/images/a.png',
        onChange,
        services: servicesWith(() => Promise.reject(new Error('x'))),
      }),
    );
    plain.querySelector<HTMLButtonElement>('button')?.click();
    expect(onChange).toHaveBeenLastCalledWith('');
  });

  it('has nothing to clear in an empty field', () => {
    const root = mount(
      propsOf({ services: servicesWith(() => Promise.reject(new Error('x'))) }),
    );
    expect(root.querySelector<HTMLButtonElement>('button')?.disabled).toBe(
      true,
    );
  });
});
