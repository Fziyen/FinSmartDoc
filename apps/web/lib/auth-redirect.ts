/** The signed-in app. `/` is the public landing page. */
export const APP_HOME = '/app';

/**
 * Where to go after signing in. Only same-site absolute paths are accepted, so a
 * crafted `?next=https://evil.example` or `//evil.example` link cannot turn the
 * login page into an open redirect. Anything else, including the landing page
 * itself, goes to the app.
 */
export function safeNextPath(next: string | null | undefined): string {
  if (!next) return APP_HOME;
  if (!next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return APP_HOME;
  // Control characters and backslashes can be normalised into a different host by browsers.
  for (const ch of next) {
    if (ch === '\\' || ch.charCodeAt(0) < 0x20 || ch.charCodeAt(0) === 0x7f) return APP_HOME;
  }
  if (next === '/' || next.startsWith('/login') || next.startsWith('/signup')) return APP_HOME;
  return next;
}

export function loginUrl(next: string): string {
  const safe = safeNextPath(next);
  return safe === APP_HOME ? '/login' : `/login?next=${encodeURIComponent(safe)}`;
}
