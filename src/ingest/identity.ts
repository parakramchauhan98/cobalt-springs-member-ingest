import type { GoldenPerson } from '../domain/types.ts';

export type IdentifiedPerson = GoldenPerson & { goldenId: string };

/**
 * Gives each person the golden ID they had before, so IDs that other systems
 * hold keep working. When two people turn out to be one, the ID of the lowest
 * vendor ID is kept. When one splits into two, only the first keeps it.
 */
export function assignGoldenIds(
  people: readonly GoldenPerson[],
  existing: ReadonlyMap<string, string>,
  newId: () => string,
): IdentifiedPerson[] {
  const used = new Set<string>();
  return people.map((person) => {
    const known = person.mbrIds
      .map((id) => existing.get(id))
      .find((id) => id !== undefined && !used.has(id));
    const goldenId = known ?? newId();
    used.add(goldenId);
    return { ...person, goldenId };
  });
}
