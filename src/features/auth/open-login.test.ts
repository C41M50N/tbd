// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest';

import { openLogin } from '@/features/auth/open-login';

describe('openLogin', () => {
  it('replaces the location with /login and reloads only on persisted pageshow events', () => {
    const replace = vi.fn();
    const reload = vi.fn();
    vi.stubGlobal('location', { replace, reload });

    openLogin();

    expect(replace).toHaveBeenCalledExactlyOnceWith('/login');

    const freshEvent = new Event('pageshow');
    Object.defineProperty(freshEvent, 'persisted', { value: false });
    window.dispatchEvent(freshEvent);
    expect(reload).not.toHaveBeenCalled();

    const bfcacheEvent = new Event('pageshow');
    Object.defineProperty(bfcacheEvent, 'persisted', { value: true });
    window.dispatchEvent(bfcacheEvent);
    expect(reload).toHaveBeenCalledOnce();
  });
});
