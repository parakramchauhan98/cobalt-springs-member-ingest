import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ExportError } from './parse.ts';
import type { ExportInput, ExportSource } from './run.ts';

export const BUNDLED_EXPORT = join(import.meta.dirname, '../../data/orchard');

/** An export in a folder, read when the run starts. */
export const exportIn = (dir: string, source = 'orchard'): ExportSource => ({
  source,
  read: () => readExport(source, dir),
});

/** Reads members_page_*.json and recent_claims.json from a folder. */
export async function readExport(source: string, dir: string): Promise<ExportInput> {
  try {
    return await readFiles(source, dir);
  } catch {
    // The original error quotes the file, so it must not travel any further.
    throw new ExportError('unreadable_file');
  }
}

async function readFiles(source: string, dir: string): Promise<ExportInput> {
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
