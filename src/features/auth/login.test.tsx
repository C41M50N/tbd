// @vitest-environment jsdom

import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { signInSocial, getSession } = vi.hoisted(() => ({
  signInSocial: vi.fn(),
  getSession: vi.fn(),
}));

vi.mock('@/features/auth/client', () => ({
  authClient: {
    signIn: {
      social: signInSocial,
    },
  },
}));

vi.mock('@/features/auth/session', () => ({
  getSession,
}));

import { Route as LoginRoute } from '@/routes/login';

const rootRoute = createRootRoute({ component: Outlet });
const loginRoute = LoginRoute.update({
  id: '/login',
  path: '/login',
  getParentRoute: () => rootRoute,
} as never);
const dashboardRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/dashboard',
  component: () => <div>Dashboard</div>,
});
const splatRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/$',
  component: () => <div>Destination</div>,
});
const routeTree = rootRoute.addChildren([
  loginRoute,
  dashboardRoute,
  splatRoute,
]);

function renderRoute(url = '/login') {
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [url] }),
  });

  render(<RouterProvider router={router as never} />);

  return { router };
}

async function renderLoginRoute(url = '/login') {
  const result = renderRoute(url);
  await screen.findByRole('button', { name: 'Continue with Google' });
  return result;
}

beforeEach(() => {
  getSession.mockReset().mockResolvedValue(null);
  signInSocial.mockReset().mockResolvedValue({ error: null });
});

describe('/login route', () => {
  it.each([
    ['default destination', '/login', '/dashboard'],
    [
      'safe redirect target',
      '/login?redirect=%2Fnotes%2F42%3Ftab%3Dedit',
      '/notes/42?tab=edit',
    ],
    [
      'off-site redirect fallback',
      '/login?redirect=https%3A%2F%2Fevil.com',
      '/dashboard',
    ],
  ])('redirects authenticated users (%s)', async (_, url, expectedHref) => {
    getSession.mockResolvedValue({ user: { id: 'user-1' } });

    const { router } = renderRoute(url);

    await waitFor(() => expect(router.state.location.href).toBe(expectedHref));
    expect(
      screen.queryByRole('button', { name: 'Continue with Google' }),
    ).not.toBeInTheDocument();
  });

  it.each([
    ['no redirect', '/login', '/dashboard', '/login'],
    [
      'safe non-default redirect',
      '/login?redirect=%2Fnotes%2F42%3Ftab%3Dedit',
      '/notes/42?tab=edit',
      '/login?redirect=%2Fnotes%2F42%3Ftab%3Dedit',
    ],
    [
      'off-site redirect',
      '/login?redirect=https%3A%2F%2Fevil.com',
      '/dashboard',
      '/login',
    ],
  ])(
    'passes expected callback URLs on Google sign-in (%s)',
    async (_, url, callbackURL, errorCallbackURL) => {
      await renderLoginRoute(url);

      fireEvent.click(
        screen.getByRole('button', { name: 'Continue with Google' }),
      );

      await waitFor(() =>
        expect(signInSocial).toHaveBeenCalledExactlyOnceWith({
          provider: 'google',
          callbackURL,
          errorCallbackURL,
        }),
      );
    },
  );

  it('shows a callback ?error= alert, hides it while pending, and stays disabled on success', async () => {
    let resolveSignIn!: (value: { error: null }) => void;
    signInSocial.mockReturnValue(
      new Promise((resolve) => {
        resolveSignIn = resolve;
      }),
    );

    await renderLoginRoute('/login?error=access_denied');

    expect(screen.getByRole('alert')).toHaveTextContent(
      "Sign-in didn't finish. Please try again.",
    );

    const button = screen.getByRole('button', { name: 'Continue with Google' });
    fireEvent.click(button);

    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    resolveSignIn({ error: null });
    await Promise.resolve();

    expect(button).toBeDisabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each([
    [
      'provider error message',
      () =>
        signInSocial.mockResolvedValue({
          error: { message: 'OAuth provider unavailable' },
        }),
      'OAuth provider unavailable',
    ],
    [
      'empty error message fallback',
      () => signInSocial.mockResolvedValue({ error: { message: '' } }),
      'Unable to sign in right now.',
    ],
    [
      'network error fallback',
      () => signInSocial.mockRejectedValue(new TypeError('Failed to fetch')),
      'Unable to sign in right now.',
    ],
  ])(
    'clears pending state and shows an alert on failure (%s)',
    async (_, arrangeFailure, expectedMessage) => {
      arrangeFailure();

      await renderLoginRoute('/login');

      const button = screen.getByRole('button', {
        name: 'Continue with Google',
      });
      fireEvent.click(button);

      expect(await screen.findByRole('alert')).toHaveTextContent(
        expectedMessage,
      );
      expect(button).toBeEnabled();
      expect(button).toHaveAttribute('aria-busy', 'false');
    },
  );
});
