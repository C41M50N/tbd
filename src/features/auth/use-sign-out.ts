import { useRef, useState } from 'react';

import { authClient } from '@/features/auth/client';
import { openLogin } from '@/features/auth/open-login';

const SIGN_OUT_TIMEOUT_MS = 10_000;
const FALLBACK_ERROR_MESSAGE = "Couldn't sign out. Check your connection, then try again.";

export function useSignOut() {
  const [isPending, setIsPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  async function signOut() {
    if (inFlightRef.current) {
      return;
    }

    inFlightRef.current = true;
    setIsPending(true);
    setErrorMessage(null);

    const failure = await endSession();

    if (failure) {
      inFlightRef.current = false;
      setIsPending(false);
      setErrorMessage(failure);
      return;
    }

    openLogin();
  }

  return { isPending, errorMessage, signOut };
}

async function endSession(): Promise<string | null> {
  try {
    const { error } = await authClient.signOut({
      // Unlike the client's `timeout` option, this includes reading the response.
      fetchOptions: { signal: AbortSignal.timeout(SIGN_OUT_TIMEOUT_MS) },
    });

    if (error) {
      return error.message || FALLBACK_ERROR_MESSAGE;
    }

    return null;
  } catch {
    return FALLBACK_ERROR_MESSAGE;
  }
}
