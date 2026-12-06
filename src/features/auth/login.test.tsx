// @vitest-environment jsdom

import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { signInSocial, getSession } = vi.hoisted(() => ({
  signInSocial:
    vi.fn<
      (input: {
        provider: string;
        callbackURL: string;
        errorCallbackURL: string;
      }) => Promise<{ error?: { message?: string } | null }>
    >(),
  getSession: vi.fn<() => Promise<unknown>>(),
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

async function renderLoginRoute(url = '/login') {
  const rootRoute = createRootRoute({ component: Outlet });
  const loginRoute = LoginRoute.update({
    id: '/login',
    path: '/login',
    getParentRoute: () => rootRoute,
  } as never);
  const router = createRouter({
    routeTree: rootRoute.addChildren([loginRoute]),
    history: createMemoryHistory({ initialEntries: [url] }),
  });

  render(<RouterProvider router={router as never} />);
  await screen.findByRole('button', { name: 'Continue with Google' });

  return { router };
}

beforeEach(() => {
  getSession.mockReset().mockResolvedValue(null);
  signInSocial.mockReset().mockResolvedValue({ error: null });
});

describe('/login route', () => {
  it('passes default callbackURL and /login errorCallbackURL when no redirect is set', async () => {
    await renderLoginRoute('/login');

    fireEvent.click(
      screen.getByRole('button', { name: 'Continue with Google' }),
    );

    await waitFor(() => expect(signInSocial).toHaveBeenCalledOnce());
    expect(signInSocial).toHaveBeenCalledWith({
      provider: 'google',
      callbackURL: '/dashboard',
      errorCallbackURL: '/login',
    });
  });

  it('preserves a safe non-default redirect in both callbackURL and errorCallbackURL', async () => {
    await renderLoginRoute('/login?redirect=%2Fnotes%2F42%3Ftab%3Dedit');

    fireEvent.click(
      screen.getByRole('button', { name: 'Continue with Google' }),
    );

    await waitFor(() => expect(signInSocial).toHaveBeenCalledOnce());
    expect(signInSocial).toHaveBeenCalledWith({
      provider: 'google',
      callbackURL: '/notes/42?tab=edit',
      errorCallbackURL: '/login?redirect=%2Fnotes%2F42%3Ftab%3Dedit',
    });
  });

  it('falls back to /dashboard and plain /login errorCallbackURL for off-site redirects', async () => {
    await renderLoginRoute('/login?redirect=https%3A%2F%2Fevil.com');

    fireEvent.click(
      screen.getByRole('button', { name: 'Continue with Google' }),
    );

    await waitFor(() => expect(signInSocial).toHaveBeenCalledOnce());
    expect(signInSocial).toHaveBeenCalledWith({
      provider: 'google',
      callbackURL: '/dashboard',
      errorCallbackURL: '/login',
    });
  });

  it('renders an alert notice for OAuth callback ?error= query params and hides it while retrying', async () => {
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
  });

  it('clears pending state and shows an alert when authClient returns an error', async () => {
    signInSocial.mockResolvedValue({
      error: { message: 'OAuth provider unavailable' },
    });

    await renderLoginRoute('/login');

    const button = screen.getByRole('button', { name: 'Continue with Google' });
    fireEvent.click(button);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'OAuth provider unavailable',
    );
    expect(button).toBeEnabled();
    expect(button).toHaveAttribute('aria-busy', 'false');
  });

  it('clears pending state and shows an alert when sign-in throws a network error', async () => {
    signInSocial.mockRejectedValue(new TypeError('Failed to fetch'));

    await renderLoginRoute('/login');

    const button = screen.getByRole('button', { name: 'Continue with Google' });
    fireEvent.click(button);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Unable to sign in right now.',
    );
    expect(button).toBeEnabled();
    expect(button).toHaveAttribute('aria-busy', 'false');
  });
});
