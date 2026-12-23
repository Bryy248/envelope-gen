// Light / dark: follows the system unless the user pins the opposite with the header toggle (two-state toggle).
// The pin lives in localStorage and in <meta name="color-scheme">, which the CSS maps to `color-scheme`.
import { create } from 'zustand';
import { lsGet, lsSet } from '../lib/storage';

export const SCHEME_KEY = 'envgen_color_scheme';
export type Scheme = 'light' | 'dark';

const meta = () =>
  typeof document === 'undefined' ? null : document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
const mq = () =>
  typeof window === 'undefined' || !window.matchMedia ? null : window.matchMedia('(prefers-color-scheme: dark)');
const systemScheme = (): Scheme => (mq()?.matches ? 'dark' : 'light');
const stored = (): Scheme | null => {
  const v = lsGet(SCHEME_KEY);
  return v === 'light' || v === 'dark' ? v : null;
};

/** The scheme on screen now. */
export function renderedScheme(): Scheme {
  const c = meta()?.content;
  return c === 'light' || c === 'dark' ? c : systemScheme();
}

export const useTheme = create<{ scheme: Scheme }>(() => ({ scheme: renderedScheme() }));

function apply(pin: Scheme | null): void {
  const m = meta();
  if (m) m.content = pin ?? 'light dark';
  useTheme.setState({ scheme: renderedScheme() });
}

/** Switch to the opposite of what is on screen; choosing the system's own scheme removes the pin. */
export function toggleScheme(): void {
  const target: Scheme = renderedScheme() === 'dark' ? 'light' : 'dark';
  // compare at storage time only: a pin that the system later happens to match is kept
  const pin = target === systemScheme() ? null : target;
  lsSet(SCHEME_KEY, pin);
  apply(pin);
}

if (typeof window !== 'undefined') {
  mq()?.addEventListener('change', () => useTheme.setState({ scheme: renderedScheme() }));
  // another tab changed the pin
  window.addEventListener('storage', (e) => {
    if (e.key === SCHEME_KEY) apply(stored());
  });
}
