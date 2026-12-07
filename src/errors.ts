export class HttpError extends Error {
  constructor(public status: number, message: string, public code: string) {
    super(message);
    this.name = 'HttpError';
  }
}

export const badRequest = (message: string) => new HttpError(400, message, 'BAD_REQUEST');
export const notFound = (message: string) => new HttpError(404, message, 'NOT_FOUND');
export const conflict = (message: string) => new HttpError(409, message, 'CONFLICT');
export const unauthorized = (message: string) => new HttpError(401, message, 'UNAUTHORIZED');
