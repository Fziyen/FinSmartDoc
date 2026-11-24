export interface AuthConfig {
  /** A session ends after this long without a request (sliding). */
  sessionIdleMs: number;
  /** A session ends this long after sign-in, however active it is. */
  sessionAbsoluteMs: number;
  /**
   * Secure cookies use the `__Host-` prefix (Secure, Path=/, no Domain). Turn off only
   * for plain-HTTP setups on hosts other than localhost.
   */
  cookieSecure: boolean;
  /** Origins allowed to make state-changing requests (CSRF defence). */
  allowedOrigins: readonly string[];
  /** Consecutive failed passwords before the account is locked. */
  lockoutThreshold: number;
  lockoutMs: number;
  signupEnabled: boolean;
}

export const SESSION_COOKIE_SECURE = '__Host-fsd_session';
export const SESSION_COOKIE_INSECURE = 'fsd_session';

export function sessionCookieName(config: Pick<AuthConfig, 'cookieSecure'>): string {
  return config.cookieSecure ? SESSION_COOKIE_SECURE : SESSION_COOKIE_INSECURE;
}
