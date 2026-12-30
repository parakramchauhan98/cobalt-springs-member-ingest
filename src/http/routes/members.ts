import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Db } from '../../db/client.ts';
import { getMember, getMemberByVendorId, searchMembers } from '../../db/queries.ts';
import { nameKey, slug } from '../../domain/normalise.ts';
import { callerOf } from '../auth.ts';
import { HttpError, parseInput } from '../errors.ts';
import { presentMember } from '../present.ts';

const limit = z.coerce.number().int().min(1).max(100).default(25);
const GoldenId = z.strictObject({ goldenId: z.uuid() });
const VendorId = z.strictObject({ mbrId: z.string().trim().min(1).max(64) });

const filters = {
  careManager: z.string().trim().min(1).max(100).optional(),
  cursor: z.uuid().optional(),
  limit,
};
const flagText = z.enum(['true', 'false']).transform((v) => v === 'true');
/** No name filter here: query strings end up in proxy logs and browser history. */
const QueryFilter = z.strictObject({ ...filters, callable: flagText.optional() });
const BodyFilter = z.strictObject({
  ...filters,
  callable: z.boolean().optional(),
  lastName: z.string().trim().min(1).max(100).optional(),
});

export function memberRoutes(app: FastifyInstance, db: Db): void {
  app.get('/members/:goldenId', async (request) => {
    const { goldenId } = parseInput(GoldenId, request.params);
    return found(await getMember(db, callerOf(request).tenantId, goldenId));
  });

  app.post('/members/lookup', async (request) => {
    const { mbrId } = parseInput(VendorId, request.body);
    return found(await getMemberByVendorId(db, callerOf(request).tenantId, mbrId));
  });

  app.get('/members', async (request) =>
    search(callerOf(request).tenantId, parseInput(QueryFilter, request.query)),
  );

  app.post('/members/search', async (request) =>
    search(callerOf(request).tenantId, parseInput(BodyFilter, request.body ?? {})),
  );

  async function search(tenantId: string, input: z.infer<typeof BodyFilter>) {
    const rows = await searchMembers(db, tenantId, {
      careManagerKey: input.careManager && slug(input.careManager),
      lastNameKey: input.lastName && nameKey(input.lastName),
      callable: input.callable,
      after: input.cursor,
      limit: input.limit + 1,
    });
    const page = rows.slice(0, input.limit);
    return {
      items: page.map(presentMember),
      nextCursor: rows.length > input.limit ? (page.at(-1)?.goldenId ?? null) : null,
    };
  }
}

function found(row: Awaited<ReturnType<typeof getMember>>) {
  if (!row) throw new HttpError(404, 'member_not_found', 'No such member.');
  return presentMember(row);
}
