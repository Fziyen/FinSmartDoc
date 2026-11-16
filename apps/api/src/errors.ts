/** Errors that map to a specific HTTP status in the central error handler. */
export class AppError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const badRequest = (message: string) => new AppError(400, 'bad_request', message);
export const forbidden = (message: string) => new AppError(403, 'forbidden', message);
export const notFound = (what: string) => new AppError(404, 'not_found', `${what} not found`);
export const conflict = (message: string, details?: Record<string, unknown>) =>
  new AppError(409, 'conflict', message, details);
export const payloadTooLarge = (limit: number) =>
  new AppError(413, 'payload_too_large', `File exceeds the ${limit}-byte upload limit`);
export const unsupportedMediaType = (message: string) =>
  new AppError(415, 'unsupported_media_type', message);
