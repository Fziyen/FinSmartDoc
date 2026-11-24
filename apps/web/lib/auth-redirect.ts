/**
 * Where to go after signing in. Only same-site absolute paths are accepted, so a
 * crafted `?next=https://evil.example` or `//evil.example` link cannot turn the
 * login page into an open redirect.
 */
export function safeNextPath(next: string | null | undefined): string {
  if (!next) return '/';
  if (!next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return '/';
  // Control characters and backslashes can be normalised into a different host by browsers.
  for (const ch of next) {
    if (ch === '\\' || ch.charCodeAt(0) < 0x20 || ch.charCodeAt(0) === 0x7f) return '/';
  }
  if (next.startsWith('/login') || next.startsWith('/signup')) return '/';
  return next;
}

export function loginUrl(next: string): string {
  const safe = safeNextPath(next);
  return safe === '/' ? '/login' : `/login?next=${encodeURIComponent(safe)}`;
}
