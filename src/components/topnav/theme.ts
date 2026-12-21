'use client';

// THE THEME, ONE BUTTON, THREE STATES UNDERNEATH.
//
// The bar used to carry a System / Light / Dark select, because a two-state
// toggle had once written the OS value into storage on the first visit and
// pinned the app to it. This keeps the three states and shows one button:
//
//   - Nothing is stored until the button is pressed, so a first visit follows
//     the OS (tokens.css's `prefers-color-scheme` block), live, as before.
//   - Pressing it flips what is on screen. When the result is what the OS asks
//     for anyway, the stored choice is REMOVED rather than written, which puts
//     the page back on "follow the system". Two presses from a fresh browser
//     therefore land where it started, not pinned to a copy of the OS value.
//
// Read through useSyncExternalStore because the Project Planning shell is
// server-rendered (localStorage does not exist there); the server snapshot is
// 'light', and the client re-reads after hydration.

const THEME_KEY = 'ufrm:theme';
const DARK_QUERY = '(prefers-color-scheme: dark)';

export type EffectiveTheme = 'light' | 'dark';

const listeners = new Set<() => void>();

function storedTheme(): EffectiveTheme | null {
  const stored = localStorage.getItem(THEME_KEY);
  return stored === 'light' || stored === 'dark' ? stored : null;
}

function systemTheme(): EffectiveTheme {
  return typeof matchMedia === 'function' && matchMedia(DARK_QUERY).matches ? 'dark' : 'light';
}

/** What the page is showing now. */
export function currentTheme(): EffectiveTheme {
  return storedTheme() ?? systemTheme();
}

export function serverTheme(): EffectiveTheme {
  return 'light';
}

export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener);
  // The OS flipping at sunset re-renders the button too. Optional calls because
  // a test double of matchMedia (jsdom has none) need not carry listeners.
  const media = typeof matchMedia === 'function' ? matchMedia(DARK_QUERY) : null;
  media?.addEventListener?.('change', listener);
  return () => {
    listeners.delete(listener);
    media?.removeEventListener?.('change', listener);
  };
}

/** Flip the page between light and dark; see the header for the storage rule. */
export function toggleTheme(): void {
  const next: EffectiveTheme = currentTheme() === 'dark' ? 'light' : 'dark';
  if (next === systemTheme()) {
    delete document.documentElement.dataset.theme;
    localStorage.removeItem(THEME_KEY);
  } else {
    document.documentElement.dataset.theme = next;
    localStorage.setItem(THEME_KEY, next);
  }
  listeners.forEach((listener) => listener());
}
