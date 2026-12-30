import type { FastifyRequest } from 'fastify';
import type { Db } from '../db/client.ts';
import { findApiKey, type Role } from '../db/queries.ts';
import { hashApiKey } from '../platform/api-key.ts';
import { HttpError } from './errors.ts';

export type Caller = { tenantId: string; role: Role };

declare module 'fastify' {
  interface FastifyRequest {
    caller: Caller | null;
  }
}

type Scheme = 'bearer' | 'basic';

/**
 * The tenant comes from the key and nowhere else, so no request can name
 * another tenant (K10, B7).
 */
export function authenticate(db: Db, scheme: Scheme, role: Role = 'read') {
  return async (request: FastifyRequest): Promise<void> => {
    const key = readKey(request.headers.authorization, scheme);
    const caller = key && (await findApiKey(db, hashApiKey(key)));
    if (!caller) throw new HttpError(401, 'unauthorized', 'A valid API key is required.');
    if (role === 'admin' && caller.role !== 'admin') {
      throw new HttpError(403, 'forbidden', 'This needs an admin key.');
    }
    request.caller = caller;
  };
}

export function callerOf(request: FastifyRequest): Caller {
  if (!request.caller) throw new Error('Route is missing authentication');
  return request.caller;
}

/** Browsers cannot send a bearer token, so the admin page takes the key as a Basic password. */
function readKey(header: string | undefined, scheme: Scheme): string | null {
  const [name = '', value = ''] = (header ?? '').split(' ');
  if (name.toLowerCase() !== scheme || !value) return null;
  if (scheme === 'bearer') return value;
  const decoded = Buffer.from(value, 'base64').toString('utf8');
  return decoded.slice(decoded.indexOf(':') + 1) || null;
}
