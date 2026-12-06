import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { type Actor, actorMiddleware } from './actor.ts';

const AUTHOR: Actor = { name: 'astroViewCMS', email: 'cms@localhost' };

/** An app whose only route answers the actor its handler reads. `middleware` is the seam, or none. */
function appReading(middleware?: Actor): Hono {
  const app = new Hono();
  if (middleware !== undefined) app.use('*', actorMiddleware(middleware));
  app.get('/who', (c) => c.json({ actor: c.get('actor') ?? null }));
  return app;
}

describe('actorMiddleware', () => {
  it('sets the actor that the route reads, with exactly its name and email', async () => {
    const response = await appReading(AUTHOR).request('/who');
    expect(response.status).toBe(200);
    expect(await response.json()).toStrictEqual({
      actor: { name: 'astroViewCMS', email: 'cms@localhost' },
    });
  });

  it('sets the same actor on every request of the app', async () => {
    const app = appReading({ name: 'Ada', email: 'ada@example.test' });
    const first = await (await app.request('/who')).json();
    const second = await (await app.request('/who')).json();
    expect(second).toStrictEqual(first);
    expect(first).toStrictEqual({
      actor: { name: 'Ada', email: 'ada@example.test' },
    });
  });

  it('leaves no actor when no middleware sets one', async () => {
    expect(await (await appReading().request('/who')).json()).toStrictEqual({
      actor: null,
    });
  });

  it('runs the route after it, so the route is still answered', async () => {
    const app = new Hono();
    app.use('*', actorMiddleware(AUTHOR));
    app.get('/ok', (c) => c.text('answered'));
    const response = await app.request('/ok');
    expect(await response.text()).toBe('answered');
  });
});
