import { createFileRoute, redirect } from '@tanstack/react-router';
import { useState } from 'react';

import { authClient } from '@/features/auth/client';
import { GoogleSignInButton } from '@/features/auth/GoogleSignInButton';
import {
  DEFAULT_REDIRECT,
  getSafeRedirect,
} from '@/features/auth/safe-redirect';
import { getSession } from '@/features/auth/session';

type LoginSearch = {
  redirect?: string;
  /** Set by Better Auth when the OAuth callback fails. */
  error?: string;
};

export const Route = createFileRoute('/login')({
  validateSearch: (search): LoginSearch => ({
    redirect: typeof search.redirect === 'string' ? search.redirect : undefined,
    error: typeof search.error === 'string' ? search.error : undefined,
  }),
  beforeLoad: async ({ search }) => {
    const session = await getSession();

    if (session) {
      throw redirect({
        href: getSafeRedirect(search.redirect),
      });
    }
  },
  component: Login,
});

function Login() {
  const search = Route.useSearch();
  const [isPending, setIsPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleGoogleSignIn = async () => {
    setIsPending(true);
    setErrorMessage(null);

    const callbackURL = getSafeRedirect(search.redirect);
    // Failures after Google redirects back land here with `?error=`, keeping
    // the original destination for the retry.
    const errorCallbackURL =
      callbackURL === DEFAULT_REDIRECT
        ? '/login'
        : `/login?${new URLSearchParams({ redirect: callbackURL })}`;

    // On success the browser leaves for Google, so the button stays pending.
    // Every failure path has to release it.
    try {
      const { error } = await authClient.signIn.social({
        provider: 'google',
        callbackURL,
        errorCallbackURL,
      });

      if (error) {
        setIsPending(false);
        setErrorMessage(error.message || 'Unable to sign in right now.');
      }
    } catch {
      setIsPending(false);
      setErrorMessage('Unable to sign in right now.');
    }
  };

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md items-center px-4 py-12">
      <section className="w-full rounded-3xl border border-black/10 bg-white/80 p-8 shadow-sm backdrop-blur">
        <p className="mb-2 text-xs font-semibold uppercase tracking-[0.3em] text-slate-500">
          Login
        </p>
        <h1 className="mb-3 text-3xl font-bold text-slate-900 sm:text-4xl">
          Sign in to continue
        </h1>
        <p className="mb-6 text-base leading-7 text-slate-600">
          Use your Google account to access protected routes.
        </p>
        <GoogleSignInButton
          onClick={handleGoogleSignIn}
          disabled={isPending}
          aria-busy={isPending}
          className="w-full"
        />
        {errorMessage ? (
          <p role="alert" className="mt-4 text-sm text-red-600">
            {errorMessage}
          </p>
        ) : null}
        {!errorMessage && !isPending ? (
          <CallbackErrorNotice error={search.error} />
        ) : null}
      </section>
    </main>
  );
}

/** Explains why the OAuth provider sent the user back here instead of signing them in. */
function CallbackErrorNotice({ error }: { error: string | undefined }) {
  if (!error) {
    return null;
  }

  return (
    <p role="alert" className="mt-4 text-sm text-red-600">
      Sign-in didn&apos;t finish. Please try again.
    </p>
  );
}
