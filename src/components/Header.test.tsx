// @vitest-environment jsdom

import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Header } from '@/components/Header';

async function renderHeader(isDev?: boolean) {
  const rootRoute = createRootRoute({
    component: () =>
      isDev === undefined ? <Header /> : <Header isDev={isDev} />,
  });
  const router = createRouter({
    routeTree: rootRoute,
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });

  render(<RouterProvider router={router as never} />);

  await screen.findByRole('link', { name: 'TanStack Start' });
}

describe('Header', () => {
  it('renders the DEV badge next to the brand link in development', async () => {
    await renderHeader(true);

    const brandLink = screen.getByRole('link', { name: 'TanStack Start' });
    const badge = screen.getByText('DEV');

    expect(brandLink).not.toContainElement(badge);
    expect(badge).toHaveClass('bg-[#147EFB]', 'text-white', 'uppercase');
  });

  it('omits the DEV badge outside development', async () => {
    await renderHeader(false);

    expect(
      screen.getByRole('link', { name: 'TanStack Start' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('DEV')).not.toBeInTheDocument();
  });

  it('defaults to import.meta.env.DEV when isDev is omitted', async () => {
    await renderHeader();

    expect(screen.getByText('DEV')).toBeInTheDocument();
  });
});
