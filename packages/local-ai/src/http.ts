import { LocalAiError } from './types';

export const joinUrl = (base: string, path: string) => `${base.replace(/\/+$/, '')}${path}`;

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/**
 * Only servers on this computer: the point of the local tier is that documents and
 * prompts never leave the user's machine for a third party. Also what the web app's
 * Content-Security-Policy allows.
 */
export type LocalUrlProblem = 'invalid' | 'protocol' | 'not_local';

/** Why a server URL is not allowed, as a code the UI can translate; null if fine. */
export function localUrlProblem(baseUrl: string): LocalUrlProblem | null {
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    return 'invalid';
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return 'protocol';
  if (!LOOPBACK.has(url.hostname)) return 'not_local';
  return null;
}

const URL_PROBLEMS: Record<LocalUrlProblem, string> = {
  invalid: 'Enter a full URL, for example http://localhost:1234/v1',
  protocol: 'Use an http:// or https:// URL',
  not_local: 'Only servers on this computer (localhost) are allowed',
};

/** The same check, as an English message (null if fine). */
export function checkLocalUrl(baseUrl: string): string | null {
  const problem = localUrlProblem(baseUrl);
  return problem ? URL_PROBLEMS[problem] : null;
}

export async function request(
  url: string,
  init: RequestInit & { corsHint: string },
): Promise<Response> {
  const { corsHint, ...rest } = init;
  const problem = checkLocalUrl(url);
  if (problem) throw new LocalAiError(problem, undefined, 'bad_url');
  let res: Response;
  try {
    res = await fetch(url, rest);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new LocalAiError(`Couldn't reach ${new URL(url).origin}.`, corsHint, 'unreachable');
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    let message = body;
    try {
      const j = JSON.parse(body) as { error?: { message?: string } | string; message?: string };
      message = (typeof j.error === 'string' ? j.error : j.error?.message) ?? j.message ?? body;
    } catch {
      // plain-text error body
    }
    throw new HttpError(res.status, message.slice(0, 300));
  }
  return res;
}

export class HttpError extends LocalAiError {
  constructor(
    readonly status: number,
    readonly body: string,
  ) {
    super(`The server answered ${String(status)}${body ? `: ${body}` : ''}`);
    this.name = 'HttpError';
  }
}

/** Reads a streamed body line by line (NDJSON or server-sent events). */
export async function* readLines(res: Response): AsyncGenerator<string> {
  if (!res.body) {
    for (const line of (await res.text()).split('\n')) if (line.trim()) yield line.trim();
    return;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) yield line;
    }
  }
  if (buf.trim()) yield buf.trim();
}

/** Embedding models are listed by some servers but cannot answer questions. */
export function isChatModel(id: string): boolean {
  return !/(^|[-_/:.])(text-)?embed(ding)?s?([-_/:.]|$)|embedding/i.test(id);
}
