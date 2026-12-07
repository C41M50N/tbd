import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { getDocumentCues } from '@/lib/document-cues';
import { Route as RootRoute } from '@/routes/__root';

describe('getDocumentCues', () => {
  it('returns the (DEV) title and dev SVG favicon in development', () => {
    const cues = getDocumentCues(true);

    expect(cues).toEqual({
      title: 'TanStack Start Starter (DEV)',
      favicon: {
        rel: 'icon',
        type: 'image/svg+xml',
        href: '/favicon-dev.svg',
      },
    });
    expect(existsSync(resolve(process.cwd(), 'public', cues.favicon.href.slice(1)))).toBe(true);
  });

  it('returns the production title and ICO favicon outside development', () => {
    const cues = getDocumentCues(false);

    expect(cues).toEqual({
      title: 'TanStack Start Starter',
      favicon: {
        rel: 'icon',
        type: 'image/x-icon',
        href: '/favicon.ico',
      },
    });
    expect(existsSync(resolve(process.cwd(), 'public', cues.favicon.href.slice(1)))).toBe(true);
  });

  it('wires the active environment cues into the root route head', async () => {
    const head = await RootRoute.options.head?.({} as never);
    const expected = getDocumentCues();

    expect(head?.meta).toContainEqual({ title: expected.title });
    expect(head?.links).toContainEqual(expected.favicon);
  });
});
