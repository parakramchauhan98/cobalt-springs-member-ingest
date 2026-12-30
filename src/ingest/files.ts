import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ExportInput } from './run.ts';

export const BUNDLED_EXPORT = join(import.meta.dirname, '../../data/orchard');

/** Reads members_page_*.json and recent_claims.json from a folder. */
export async function readExport(source: string, dir: string): Promise<ExportInput> {
  const names = await readdir(dir);
  const read = async (name: string): Promise<unknown> =>
    JSON.parse(await readFile(join(dir, name), 'utf8'));
  const pages = names.filter((n) => /^members_page_\d+\.json$/.test(n));
  return {
    source,
    memberPages: await Promise.all(pages.map(read)),
    ...(names.includes('recent_claims.json') && { claims: await read('recent_claims.json') }),
  };
}
