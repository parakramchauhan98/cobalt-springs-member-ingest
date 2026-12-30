import { nameKey } from './normalise.ts';

/**
 * Formal name, then the short forms people use for it. A short form may appear
 * twice. Left out are short forms that are common names in their own right, such
 * as Nathan or Rita: twins can be called Jonathan and Nathan, and a missed merge
 * costs less than a wrong one.
 */
const FORMAL_TO_SHORT: Record<string, string[]> = {
  alejandro: ['alex', 'ale', 'jandro'],
  alexander: ['alex', 'al', 'xander'],
  andrew: ['andy', 'drew'],
  anthony: ['tony', 'ant'],
  barbara: ['barb', 'babs'],
  beatriz: ['bea', 'betty'],
  charles: ['charlie', 'chuck', 'chas'],
  christopher: ['chris', 'topher'],
  clifford: ['cliff'],
  curtis: ['curt'],
  daniel: ['dan', 'danny'],
  david: ['dave', 'davey'],
  deborah: ['deb', 'debbie'],
  dolores: ['lola', 'lolita', 'dolly'],
  dorothy: ['dot', 'dottie', 'dolly'],
  edward: ['ed', 'eddie', 'ted', 'ned'],
  elizabeth: ['liz', 'lizzie', 'beth', 'betty', 'betsy'],
  esperanza: ['espe', 'pera'],
  francisco: ['paco', 'pancho', 'frank', 'cisco'],
  gloria: ['glo'],
  guadalupe: ['lupe', 'lupita'],
  harold: ['hal', 'harry'],
  james: ['jim', 'jimmy'],
  jennifer: ['jen', 'jenny'],
  john: ['jack', 'johnny'],
  jonathan: ['jon', 'jonny'],
  joseph: ['joe', 'joey'],
  jose: ['pepe'],
  katherine: ['kate', 'katie', 'kathy', 'kat', 'kitty'],
  lucia: ['lucy', 'lu'],
  margaret: ['maggie', 'meg', 'peggy', 'marge'],
  matthew: ['matt'],
  michael: ['mike', 'mick', 'mickey'],
  patricia: ['pat', 'patty', 'patti', 'trish', 'tricia'],
  patrick: ['pat', 'paddy'],
  raymond: ['ray'],
  richard: ['rick', 'rich', 'dick', 'ricky'],
  robert: ['bob', 'bobby', 'rob', 'robbie', 'bert'],
  steven: ['steve'],
  susan: ['sue', 'susie'],
  theodore: ['ted', 'teddy', 'theo'],
  thomas: ['tom', 'tommy'],
  vernon: ['vern'],
  william: ['bill', 'billy', 'will', 'willie'],
  yolanda: ['yoli', 'yola'],
};

/** Spellings that are the same formal name. */
const SAME_NAME: Record<string, string> = {
  catherine: 'katherine',
  kathryn: 'katherine',
  stephen: 'steven',
  deborrah: 'deborah',
  debra: 'deborah',
};

const formalNamesByShort = new Map<string, Set<string>>();
for (const [formal, shorts] of Object.entries(FORMAL_TO_SHORT)) {
  for (const short of shorts) {
    formalNamesByShort.set(short, (formalNamesByShort.get(short) ?? new Set()).add(formal));
  }
}

function formalNames(name: string): Set<string> {
  const key = nameKey(name);
  const canonical = SAME_NAME[key] ?? key;
  return new Set([canonical, ...(formalNamesByShort.get(key) ?? [])]);
}

/** True when both names can stand for the same formal name: Lola and Dolores, Bill and William. */
export function couldBeSameFirstName(a: string, b: string): boolean {
  const namesOfB = formalNames(b);
  return [...formalNames(a)].some((name) => namesOfB.has(name));
}
