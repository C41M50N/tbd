// @vitest-environment jsdom

import { createRootRoute } from '@tanstack/react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/routeTree.gen', () => ({
  routeTree: createRootRoute(),
}));

import { installBfcacheReloadGuard, openLogin } from '@/features/auth/open-login';
import { getRouter } from '@/router';

type RegisteredListener = {
  type: string;
  listener: EventListenerOrEventListenerObject;
  options?: boolean | AddEventListenerOptions;
};

const registeredListeners: RegisteredListener[] = [];

beforeEach(() => {
  const originalAddEventListener = window.addEventListener.bind(window);
  vi.spyOn(window, 'addEventListener').mockImplementation(
    (type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) => {
      registeredListeners.push({ type, listener, options });
      originalAddEventListener(type, listener, options);
    },
  );
});

afterEach(() => {
  for (const { type, listener, options } of registeredListeners.splice(0)) {
    window.removeEventListener(type, listener, options);
  }
});

function dispatchPageShow(persisted: boolean) {
  const event = new Event('pageshow');
  Object.defineProperty(event, 'persisted', { value: persisted });
  window.dispatchEvent(event);
}

describe('openLogin', () => {
  it('replaces the current location with /login', () => {
    const replace = vi.fn();
    vi.stubGlobal('location', { replace, reload: vi.fn() });

    openLogin();

    expect(replace).toHaveBeenCalledExactlyOnceWith('/login');
  });

  it('reloads only on persisted pageshow events (bfcache)', () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { replace: vi.fn(), reload });

    openLogin();

    dispatchPageShow(false);
    expect(reload).not.toHaveBeenCalled();

    dispatchPageShow(true);
    expect(reload).toHaveBeenCalledOnce();
  });
});

describe('bfcache reload guard', () => {
  it('installs during client router initialization so an earlier authenticated document reloads on bfcache restore', () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { replace: vi.fn(), reload });

    // Simulates an earlier document (e.g. /dashboard) that initialized the client
    // router and entered bfcache without ever calling openLogin() itself.
    getRouter();

    dispatchPageShow(false);
    expect(reload).not.toHaveBeenCalled();

    dispatchPageShow(true);
    expect(reload).toHaveBeenCalledOnce();
  });

  it('is idempotent when combined with openLogin and supports cleanup', () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { replace: vi.fn(), reload });

    const uninstall = installBfcacheReloadGuard();
    openLogin();

    dispatchPageShow(true);
    expect(reload).toHaveBeenCalledOnce();

    uninstall();
    dispatchPageShow(true);
    expect(reload).toHaveBeenCalledOnce();
  });
});
