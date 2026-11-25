import { describe, expect, it } from 'vitest';
import { fileKind, formatBytes, formatDate, formatRelativeTime } from '../lib/format';
import { messages } from '../lib/i18n';

describe('formatBytes', () => {
  it('uses B, KB, MB with sensible precision', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(3_072)).toBe('3.0 KB');
    expect(formatBytes(509_000)).toBe('497 KB');
    expect(formatBytes(11.4 * 1024 * 1024)).toBe('11 MB');
  });

  it('uses a decimal comma in Finnish and Swedish', () => {
    expect(formatBytes(3_072, 'fi')).toBe('3,0 KB');
    expect(formatBytes(3_072, 'sv')).toBe('3,0 KB');
  });
});

describe('formatRelativeTime', () => {
  const now = new Date('2026-11-16T12:00:00Z');

  it('shows recent times relatively and old ones as dates', () => {
    const t = messages.en.time;
    expect(formatRelativeTime('2026-11-16T11:59:50Z', t, 'en', now)).toBe('just now');
    expect(formatRelativeTime('2026-11-16T11:50:00Z', t, 'en', now)).toBe('10 min ago');
    expect(formatRelativeTime('2026-11-16T06:00:00Z', t, 'en', now)).toBe('6 h ago');
    expect(formatRelativeTime('2026-11-13T12:00:00Z', t, 'en', now)).toBe('3 d ago');
    expect(formatRelativeTime('2026-10-01T12:00:00Z', t, 'en', now)).toBe('1 Oct 2026');
  });

  it('follows the interface language', () => {
    expect(formatRelativeTime('2026-11-16T11:50:00Z', messages.fi.time, 'fi', now)).toBe(
      '10 min sitten',
    );
    expect(formatRelativeTime('2026-11-16T06:00:00Z', messages.sv.time, 'sv', now)).toBe(
      'för 6 h sedan',
    );
    expect(formatDate('2026-10-01T12:00:00Z', 'fi')).toBe('1.10.2026');
  });
});

describe('fileKind', () => {
  it('labels PDF, DOCX, XLSX and CSV', () => {
    expect(fileKind('text/csv')).toBe('CSV');
    expect(fileKind('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')).toBe(
      'XLSX',
    );
    expect(fileKind('application/pdf')).toBe('PDF');
    expect(
      fileKind('application/vnd.openxmlformats-officedocument.wordprocessingml.document'),
    ).toBe('DOCX');
  });
});
