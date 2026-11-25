import { describe, expect, it } from 'vitest';
import { APP_HOME, loginUrl, safeNextPath } from '../lib/auth-redirect';

describe('safeNextPath', () => {
  it('keeps same-site paths with their query', () => {
    expect(safeNextPath('/app')).toBe('/app');
    expect(safeNextPath('/app/documents?x=1')).toBe('/app/documents?x=1');
  });

  it('sends the landing page and the auth pages to the app', () => {
    expect(safeNextPath('/')).toBe(APP_HOME);
    expect(safeNextPath('/login?next=/x')).toBe(APP_HOME);
    expect(safeNextPath('/signup')).toBe(APP_HOME);
  });

  it('refuses anything that could leave the site', () => {
    for (const next of [
      null,
      '',
      'https://evil.example',
      '//evil.example',
      '/\\evil.example',
      '/%0a/evil.example'.replace('%0a', '\n'),
      '/foo\\bar',
      'javascript:alert(1)',
    ]) {
      expect(safeNextPath(next), String(next)).toBe(APP_HOME);
    }
  });
});

describe('loginUrl', () => {
  it('encodes the return path', () => {
    expect(loginUrl('/app')).toBe('/login');
    expect(loginUrl('/app/a?b=c&d')).toBe('/login?next=%2Fapp%2Fa%3Fb%3Dc%26d');
    expect(loginUrl('//evil.example')).toBe('/login');
  });
});
