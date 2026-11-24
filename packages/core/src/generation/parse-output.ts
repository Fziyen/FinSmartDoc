import { z } from 'zod';
import { LlmError, StructuredAnswerSchema, type StructuredAnswer } from './provider.js';

/** JSON Schema of the answer, for servers that support constrained decoding. */
export const ANSWER_JSON_SCHEMA = z.toJSONSchema(StructuredAnswerSchema) as Record<string, unknown>;

/**
 * Parses an answer written by a model we do not control (any local model, any server).
 * Tolerates what small models commonly add around the JSON: reasoning in <think> tags,
 * Markdown code fences, or a sentence before and after. Everything else is rejected;
 * citations are still validated against the retrieved set afterwards.
 */
export function parseModelAnswer(raw: string): StructuredAnswer {
  const text = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/```(?:json)?/gi, '')
    .trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) {
    throw new LlmError('The model did not return a JSON answer', false);
  }
  let json: unknown;
  try {
    json = JSON.parse(text.slice(start, end + 1));
  } catch {
    throw new LlmError('The model returned malformed JSON', false);
  }
  const parsed = StructuredAnswerSchema.safeParse(json);
  if (!parsed.success) {
    throw new LlmError('The model answer did not match the expected format', false);
  }
  return parsed.data;
}
