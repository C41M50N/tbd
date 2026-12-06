// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { signOut, openLogin } = vi.hoisted(() => ({
  signOut: vi.fn(),
  openLogin: vi.fn(),
}));

vi.mock('@/features/auth/client', () => ({
  authClient: { signOut },
}));

vi.mock('@/features/auth/open-login', () => ({
  openLogin,
}));

import { SignOutButton } from '@/features/auth/SignOutButton';

const FALLBACK_ERROR =
  "Couldn't sign out. Check your connection, then try again.";

beforeEach(() => {
  signOut.mockReset().mockResolvedValue({ error: null });
  openLogin.mockReset();
});

describe('SignOutButton', () => {
  it('signs out with an abort signal, ignores repeat clicks while pending, and opens login on success', async () => {
    let resolveSignOut!: (value: { error: null }) => void;
    signOut.mockReturnValue(
      new Promise((resolve) => {
        resolveSignOut = resolve;
      }),
    );

    render(<SignOutButton />);

    const button = screen.getByRole('button', { name: 'Sign out' });
    fireEvent.click(button);
    fireEvent.click(button);

    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(button).toHaveTextContent('Signing out...');
    expect(signOut).toHaveBeenCalledExactlyOnceWith({
      fetchOptions: { signal: expect.any(AbortSignal) },
    });
    expect(openLogin).not.toHaveBeenCalled();

    resolveSignOut({ error: null });

    await waitFor(() => expect(openLogin).toHaveBeenCalledOnce());
    expect(button).toBeDisabled();
  });

  it.each([
    [
      'server error message',
      () =>
        signOut.mockResolvedValue({
          error: { message: 'Session service down' },
        }),
      'Session service down',
    ],
    [
      'empty error message fallback',
      () => signOut.mockResolvedValue({ error: { message: '' } }),
      FALLBACK_ERROR,
    ],
    [
      'network error fallback',
      () => signOut.mockRejectedValue(new Error('Network offline')),
      FALLBACK_ERROR,
    ],
  ])(
    're-enables the button and renders an alert on failure (%s)',
    async (_, arrangeFailure, expectedMessage) => {
      arrangeFailure();

      render(<SignOutButton />);

      const button = screen.getByRole('button', { name: 'Sign out' });
      fireEvent.click(button);

      expect(await screen.findByRole('alert')).toHaveTextContent(
        expectedMessage,
      );
      expect(button).toBeEnabled();
      expect(button).toHaveAttribute('aria-busy', 'false');
      expect(button).toHaveTextContent('Sign out');
      expect(openLogin).not.toHaveBeenCalled();
    },
  );

  it('clears the alert and allows retrying after a failed sign-out', async () => {
    signOut
      .mockResolvedValueOnce({ error: { message: 'Session service down' } })
      .mockResolvedValueOnce({ error: null });

    render(<SignOutButton />);

    const button = screen.getByRole('button', { name: 'Sign out' });
    fireEvent.click(button);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Session service down',
    );

    fireEvent.click(button);

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await waitFor(() => expect(openLogin).toHaveBeenCalledOnce());
    expect(signOut).toHaveBeenCalledTimes(2);
  });
});
