import { describe, expect, it } from 'vitest';
import { loginUrl, safeNextPath } from '../lib/auth-redirect';

describe('safeNextPath', () => {
  it('keeps same-site paths with their query', () => {
    expect(safeNextPath('/')).toBe('/');
    expect(safeNextPath('/documents?x=1')).toBe('/documents?x=1');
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
      '/login?next=/x',
      '/signup',
    ]) {
      expect(safeNextPath(next), String(next)).toBe('/');
    }
  });
});

describe('loginUrl', () => {
  it('encodes the return path', () => {
    expect(loginUrl('/')).toBe('/login');
    expect(loginUrl('/a?b=c&d')).toBe('/login?next=%2Fa%3Fb%3Dc%26d');
    expect(loginUrl('//evil.example')).toBe('/login');
  });
});
