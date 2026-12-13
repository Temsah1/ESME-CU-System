// @vitest-environment jsdom
import { webcrypto } from 'node:crypto';
import React from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { STORAGE_KEYS, TARGET_VERSION } from './storage/migrations';

const ADMIN = {
  fullName: 'Kareem Tamer',
  email: 'kareem.admin@esme-cu.edu',
  username: 'kareem.admin',
  password: 'Adm1n#Kx91',
};

beforeAll(() => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      private readonly cb: (entries: { isIntersecting: boolean; intersectionRatio: number; target: Element }[]) => void;
      constructor(cb: (entries: { isIntersecting: boolean; intersectionRatio: number; target: Element }[]) => void) {
        this.cb = cb;
      }
      observe(target: Element) {
        this.cb([{ isIntersecting: true, intersectionRatio: 1, target }]);
      }
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
    } as unknown as typeof IntersectionObserver,
  );
  window.matchMedia = ((query: string) => ({
    matches: /prefers-reduced-motion: reduce/.test(query) || query.includes('min-width'),
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
  window.scrollTo = () => {};
});

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem(STORAGE_KEYS.version, TARGET_VERSION);
  vi.stubEnv('DEV', true);
});

afterEach(() => {
  cleanup();
});

describe('App React Router navigation & route guards', () => {
  it('renders public /, /join, and /login directly from URL entries and redirects unknown routes to /', async () => {
    const { App } = await import('./App');

    render(<App initialEntries={['/join']} />);
    expect(await screen.findByText('Join ESME CU Student Chapter')).toBeTruthy();
    cleanup();

    render(<App initialEntries={['/login']} />);
    expect(await screen.findByText(/Member & board workspace|First administrator setup/)).toBeTruthy();
    cleanup();

    render(<App initialEntries={['/nonexistent-route']} />);
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1, name: /Welcome to ESME CU Chapter/ })).toBeTruthy(),
    );
  });

  it('redirects signed-out deep links to /app/tasks back to /login and returns to the deep link after sign-in', async () => {
    const { createLocalDevAdapter } = await import('./auth/localDevAdapter');
    const adapter = createLocalDevAdapter();
    await adapter.bootstrapPrimaryAdmin({ ...ADMIN, confirmPassword: ADMIN.password });
    await adapter.signOut();

    const { App } = await import('./App');
    render(<App initialEntries={['/app/tasks']} />);

    const passwordInput = await screen.findByLabelText(/^Password/);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/^Email or username/), ADMIN.username);
    await user.type(passwordInput, ADMIN.password);
    await user.click(screen.getByRole('button', { name: /^Sign in$/ }));

    expect(
      await screen.findByRole('heading', { level: 1, name: /Tasks Command|Task Command & Delivery Center/ }, { timeout: 10000 }),
    ).toBeTruthy();
  });

  it('supports deep links into specific dashboard screens and respects RequireCapability guards', async () => {
    const { createLocalDevAdapter } = await import('./auth/localDevAdapter');
    const adapter = createLocalDevAdapter();
    await adapter.bootstrapPrimaryAdmin({ ...ADMIN, confirmPassword: ADMIN.password });
    const signInRes = await adapter.signIn(ADMIN.username, ADMIN.password);
    expect(signInRes.identity.username).toBe(ADMIN.username);

    const { App } = await import('./App');
    render(<App initialEntries={['/app/members']} />);

    expect(
      await screen.findByRole('heading', { level: 1, name: /Members Directory/ }, { timeout: 10000 }),
    ).toBeTruthy();

    cleanup();
    await adapter.signOut();
    const memberRes = await adapter.register({
      fullName: 'Member DeepLink',
      email: 'member.deeplink@esme-cu.edu',
      username: 'member.dl',
      password: ADMIN.password,
      confirmPassword: ADMIN.password,
      acceptedPolicies: true,
    });
    expect(memberRes.ok).toBe(true);
    await adapter.signIn('member.dl', ADMIN.password);

    render(<App initialEntries={['/app/moderator']} />);
    expect(await screen.findByText('Access restricted', {}, { timeout: 10000 })).toBeTruthy();
  });

  it('updates browser URL and supports back/forward navigation with BrowserRouter', async () => {
    window.history.replaceState({}, '', '/');
    const { App } = await import('./App');
    render(<App useBrowserRouter />);

    const user = userEvent.setup();
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1, name: /Welcome to ESME CU Chapter/ })).toBeTruthy(),
    );

    await user.click(screen.getByRole('button', { name: /Join ESME/ }));
    await screen.findByText('Join ESME CU Student Chapter');
    expect(window.location.pathname).toBe('/join');

    window.history.back();
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1, name: /Welcome to ESME CU Chapter/ })).toBeTruthy(),
    );
  });
});
