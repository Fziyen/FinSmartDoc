import { describe, expect, it } from 'vitest';
import { detectLanguage } from '../src/language/detect.js';
import {
  ANSWER_SYSTEM_PROMPT,
  NOT_FOUND_MESSAGES,
  notFoundMessage,
} from '../src/generation/prompt.js';

describe('notFoundMessage', () => {
  it('returns the abstention sentence in the question language', () => {
    expect(notFoundMessage('fi')).toBe('Vastausta ei löytynyt annetuista asiakirjoista.');
    expect(notFoundMessage('en')).toBe('The answer was not found in the provided documents.');
    expect(notFoundMessage('sv')).toBe('Svaret hittades inte i de tillhandahållna dokumenten.');
  });

  it('falls back to English for other languages', () => {
    expect(notFoundMessage('other')).toBe(NOT_FOUND_MESSAGES.en);
  });

  it('writes each sentence in its own language', () => {
    for (const [language, message] of Object.entries(NOT_FOUND_MESSAGES)) {
      expect(detectLanguage(message).language).toBe(language);
    }
  });
});

describe('ANSWER_SYSTEM_PROMPT', () => {
  it('lists every abstention sentence and names Swedish', () => {
    for (const message of Object.values(NOT_FOUND_MESSAGES)) {
      expect(ANSWER_SYSTEM_PROMPT).toContain(`"${message}"`);
    }
    expect(ANSWER_SYSTEM_PROMPT).toContain('Finnish, English or Swedish');
  });
});
