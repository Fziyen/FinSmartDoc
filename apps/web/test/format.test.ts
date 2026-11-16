import { describe, expect, it } from 'vitest';
import { fileKind, formatBytes, formatRelativeTime } from '../lib/format';

describe('formatBytes', () => {
  it('uses B, KB, MB with sensible precision', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(3_072)).toBe('3.0 KB');
    expect(formatBytes(509_000)).toBe('497 KB');
    expect(formatBytes(11.4 * 1024 * 1024)).toBe('11 MB');
  });
});

describe('formatRelativeTime', () => {
  const now = new Date('2026-11-16T12:00:00Z');
  it('shows recent times relatively and old ones as dates', () => {
    expect(formatRelativeTime('2026-11-16T11:59:50Z', now)).toBe('just now');
    expect(formatRelativeTime('2026-11-16T11:50:00Z', now)).toBe('10 min ago');
    expect(formatRelativeTime('2026-11-16T06:00:00Z', now)).toBe('6 h ago');
    expect(formatRelativeTime('2026-11-13T12:00:00Z', now)).toBe('3 d ago');
    expect(formatRelativeTime('2026-10-01T12:00:00Z', now)).toBe('1 Oct 2026');
  });
});

describe('fileKind', () => {
  it('labels PDF and DOCX', () => {
    expect(fileKind('application/pdf')).toBe('PDF');
    expect(
      fileKind('application/vnd.openxmlformats-officedocument.wordprocessingml.document'),
    ).toBe('DOCX');
  });
});
