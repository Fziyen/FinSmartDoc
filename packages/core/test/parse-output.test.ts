import { describe, expect, it } from 'vitest';
import { ANSWER_JSON_SCHEMA, LlmError, parseModelAnswer } from '../src/index.js';

const answer = {
  found: true,
  answer: 'Due 14.12. [C1].',
  citations: [{ chunk: 'C1', quote: '14.12.2026' }],
};

describe('parseModelAnswer', () => {
  it('accepts plain JSON and JSON wrapped in reasoning, fences or chatter', () => {
    const json = JSON.stringify(answer);
    for (const raw of [
      json,
      `\`\`\`json\n${json}\n\`\`\``,
      `<think>The invoice says {due} somewhere.</think>${json}`,
      `Here is the answer:\n${json}\nHope that helps!`,
    ]) {
      expect(parseModelAnswer(raw)).toEqual(answer);
    }
  });

  it('rejects anything that is not the answer shape', () => {
    for (const raw of ['', 'The due date is 14.12.', '{"found": true', '{"answer": 5}', '[1,2]']) {
      expect(() => parseModelAnswer(raw), raw).toThrow(LlmError);
    }
  });

  it('exposes the JSON schema for constrained decoding', () => {
    expect(ANSWER_JSON_SCHEMA).toMatchObject({
      type: 'object',
      required: expect.arrayContaining(['found', 'answer', 'citations']) as unknown,
    });
  });
});
