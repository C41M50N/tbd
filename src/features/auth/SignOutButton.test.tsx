// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { signOut, openLogin } = vi.hoisted(() => ({
  signOut:
    vi.fn<
      (options?: {
        fetchOptions?: { signal?: AbortSignal };
      }) => Promise<{ error?: { message?: string } | null }>
    >(),
  openLogin: vi.fn(),
}));

vi.mock('@/features/auth/client', () => ({
  authClient: { signOut },
}));

vi.mock('@/features/auth/open-login', () => ({
  openLogin,
}));

import { SignOutButton } from '@/features/auth/SignOutButton';

beforeEach(() => {
  signOut.mockReset().mockResolvedValue({ error: null });
  openLogin.mockReset();
});

describe('SignOutButton', () => {
  it('signs out with an abort signal, disables while pending, and opens login on success', async () => {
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
    expect(signOut).toHaveBeenCalledOnce();
    expect(signOut.mock.calls[0]?.[0]?.fetchOptions?.signal).toBeInstanceOf(
      AbortSignal,
    );
    expect(openLogin).not.toHaveBeenCalled();

    resolveSignOut({ error: null });

    await waitFor(() => expect(openLogin).toHaveBeenCalledOnce());
    expect(button).toBeDisabled();
  });

  it('re-enables the button and renders an alert when sign-out returns an error', async () => {
    signOut.mockResolvedValue({ error: { message: 'Session service down' } });

    render(<SignOutButton />);

    const button = screen.getByRole('button', { name: 'Sign out' });
    fireEvent.click(button);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Session service down',
    );
    expect(button).toBeEnabled();
    expect(button).toHaveTextContent('Sign out');
    expect(openLogin).not.toHaveBeenCalled();
  });

  it('re-enables the button and renders a fallback alert when sign-out rejects', async () => {
    signOut.mockRejectedValue(new Error('Network offline'));

    render(<SignOutButton />);

    const button = screen.getByRole('button', { name: 'Sign out' });
    fireEvent.click(button);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Couldn't sign out. Check your connection, then try again.",
    );
    expect(button).toBeEnabled();
    expect(openLogin).not.toHaveBeenCalled();
  });
});
