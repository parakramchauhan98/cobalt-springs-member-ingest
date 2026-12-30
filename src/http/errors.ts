import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { isStorableText } from '../platform/text.ts';

export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
  }
}

/** Text that can be passed to the database. */
export const safeText = (max: number) => z.string().trim().min(1).max(max).refine(isStorableText);

/** Reports which fields are wrong without echoing what was sent. */
export function parseInput<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const fields = result.error.issues.map((issue) => {
    const unknownKeys = issue.code === 'unrecognized_keys' ? 'unexpected field' : issue.code;
    return `${issue.path.join('.') || 'request'}: ${unknownKeys}`;
  });
  throw new HttpError(400, 'invalid_request', [...new Set(fields)].join('; '));
}

export function registerErrorHandling(app: FastifyInstance): void {
  app.setNotFoundHandler(async (_request, reply) =>
    reply.status(404).send({ error: { code: 'not_found', message: 'No such route.' } }),
  );

  app.setErrorHandler(async (error, request, reply) => {
    if (error instanceof HttpError) {
      // Lets a browser ask for the key when someone opens the admin page.
      if (error.status === 401 && request.routeOptions.url === '/admin') {
        reply.header('www-authenticate', 'Basic realm="admin", charset="UTF-8"');
      }
      return reply.status(error.status).send({
        error: { code: error.code, message: error.message, requestId: request.id },
      });
    }
    // Fastify's own client errors, such as malformed JSON or a body that is too large.
    const status = (error as { statusCode?: number }).statusCode ?? 500;
    if (status < 500) {
      return reply.status(status).send({
        error: {
          code: 'invalid_request',
          message: 'The request could not be read.',
          requestId: request.id,
        },
      });
    }
    request.log.error({ err: error }, 'request failed');
    return reply.status(500).send({
      error: { code: 'internal_error', message: 'Something went wrong.', requestId: request.id },
    });
  });
}
