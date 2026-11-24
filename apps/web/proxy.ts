import { NextResponse, type NextRequest } from 'next/server';
import { loginUrl } from './lib/auth-redirect';

/** Either cookie name the API may use (`__Host-` when secure, plain otherwise). */
const SESSION_COOKIES = ['__Host-fsd_session', 'fsd_session'];

/**
 * Optimistic check only: no session cookie means "go sign in" without rendering the
 * app. The API validates the session on every request; this never grants access.
 */
export function proxy(request: NextRequest) {
  const hasSession = SESSION_COOKIES.some((name) => request.cookies.has(name));
  if (hasSession) return NextResponse.next();
  const { pathname, search } = request.nextUrl;
  return NextResponse.redirect(new URL(loginUrl(pathname + search), request.url));
}

export const config = {
  // Everything except the auth pages, the API proxy and static assets.
  matcher: ['/((?!login|signup|api|_next/static|_next/image|favicon.ico|icon.svg).*)'],
};
