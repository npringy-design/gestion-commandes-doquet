// =============================================================
// utils/ratioImportNames.ts
// Nettoyage et comparaison des libellés produits de l'import inventaire.
// Module pur (aucune dépendance) partagé par la lecture CSV et par le
// rapprochement automatique de Calcul vente ratio.
// =============================================================

export const ALIAS_SEPARATOR = ' || ';

const GRAMMAGE_PATTERN = /(\d+(?:[.,]\d+)?)\s*(kg|gr|g|ml|cl|l)(?![a-z0-9])/g;
const GRAMMAGE_TOKEN_PATTERN = /^\d+(?:\.\d+)?(?:g|ml)$/;

const STOP_WORDS = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'au', 'aux', 'et', 'a', 'd', 'l']);

const stripAccents = (value: string) =>
  value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

// Ramène un grammage à une unité de base : g pour les poids, ml pour les volumes.
const toCanonicalGrammage = (rawValue: string, unit: string): string => {
  const value = parseFloat(rawValue.replace(',', '.'));
  if (!Number.isFinite(value)) return '';
  const factor: Record<string, number> = { kg: 1000, gr: 1, g: 1, l: 1000, cl: 10, ml: 1 };
  const baseUnit = unit === 'kg' || unit === 'gr' || unit === 'g' ? 'g' : 'ml';
  return `${Math.round(value * factor[unit] * 1000) / 1000}${baseUnit}`;
};

// Nettoyage commun : minuscules, sans accents, sans « -p », « hippo », « (surg) »,
// « *** » ni codes d'opération (OP1112, AH26). Le grammage est conservé sous
// une forme canonique (« 100 g » et « 100g » donnent « 100g »).
export const cleanImportName = (value: string): string => {
  const withoutNoise = stripAccents(String(value || ''))
    .replace(/\(\s*surg\s*\)/g, ' ')
    .replace(/\*{3}/g, ' ')
    .replace(/\b(?:op|ah)\d+\b/g, ' ')
    .replace(/\bhippo\b/g, ' ')
    .replace(/(^|\s)-p(?=\s|$)/g, ' ');

  return withoutNoise
    .replace(GRAMMAGE_PATTERN, (_match, amount: string, unit: string) => ` ${toCanonicalGrammage(amount, unit)} `)
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};

const cleanedTokens = (value: string): string[] =>
  cleanImportName(value).split(' ').filter(Boolean);

// Grammage de référence d'un libellé (vide s'il n'en contient pas).
export const getNameGrammage = (value: string): string =>
  Array.from(new Set(cleanedTokens(value).filter((token) => GRAMMAGE_TOKEN_PATTERN.test(token))))
    .sort()
    .join(',');

// Mots significatifs du libellé nettoyé, grammage exclu.
export const getNameWords = (value: string): string[] =>
  cleanedTokens(value).filter((token) => !GRAMMAGE_TOKEN_PATTERN.test(token) && !STOP_WORDS.has(token));

export type CandidateMatch = 'same' | 'grammageDiffers' | 'none';

// Tous les mots du nom le plus court doivent figurer dans le plus long.
export const compareImportNames = (aliasName: string, candidateName: string): CandidateMatch => {
  const aliasWords = new Set(getNameWords(aliasName));
  const candidateWords = new Set(getNameWords(candidateName));
  if (aliasWords.size === 0 || candidateWords.size === 0) return 'none';

  const [shorter, longer] = aliasWords.size <= candidateWords.size
    ? [aliasWords, candidateWords]
    : [candidateWords, aliasWords];
  const isSubset = Array.from(shorter).every((word) => longer.has(word));
  if (!isSubset) return 'none';

  return getNameGrammage(aliasName) === getNameGrammage(candidateName) ? 'same' : 'grammageDiffers';
};

// Mots d'emballage ou de conditionnement, sans valeur pour reconnaître un produit.
const GENERIC_WORDS = new Set([
  'bouteille', 'bouteilles', 'bte', 'btl', 'pet', 'vp', 'vc', 'vr', 'fut', 'canette',
  'pot', 'carton', 'piece', 'pieces', 'sachet', 'boite', 'bac', 'sac', 'x', 'kg', 'g', 'l', 'cl',
]);

const significantWords = (value: string): string[] =>
  Array.from(new Set(getNameWords(value).filter((word) => !GENERIC_WORDS.has(word))));

// Mots du libellé + concaténations de mots voisins (« fuze tea » ~ « fuzetea »).
const wordBag = (words: string[]): Set<string> => {
  const bag = new Set(words);
  for (let i = 0; i < words.length - 1; i += 1) bag.add(words[i] + words[i + 1]);
  return bag;
};

export const MIN_SIMILARITY = 0.6;
export const MIN_SHARED_WORDS = 2;

// Proximité (0 à 1) de deux libellés, utilisée UNIQUEMENT pour proposer un
// rapprochement à confirmer : elle ne déclenche jamais de liaison automatique.
export const getNameSimilarity = (aName: string, bName: string): number => {
  const a = significantWords(aName);
  const b = significantWords(bName);
  if (a.length === 0 || b.length === 0) return 0;

  const bagA = wordBag(a);
  const bagB = wordBag(b);
  const sharedA = a.filter((word) => bagB.has(word)).length;
  const sharedB = b.filter((word) => bagA.has(word)).length;
  const scoreA = sharedA >= MIN_SHARED_WORDS ? sharedA / a.length : 0;
  const scoreB = sharedB >= MIN_SHARED_WORDS ? sharedB / b.length : 0;
  const score = Math.max(scoreA, scoreB);
  return score >= MIN_SIMILARITY ? score : 0;
};

export const parseAliases = (searchName: string | undefined): string[] =>
  String(searchName || '')
    .split('||')
    .map((alias) => alias.trim())
    .filter(Boolean);

export const getAliasKeys = (searchName: string | undefined): Set<string> =>
  new Set(parseAliases(searchName).map(cleanImportName).filter(Boolean));

export const hasAlias = (searchName: string | undefined, alias: string): boolean =>
  getAliasKeys(searchName).has(cleanImportName(alias));

export const addAlias = (searchName: string | undefined, alias: string): string => {
  const trimmed = alias.trim();
  if (!trimmed || hasAlias(searchName, trimmed)) return String(searchName || '');
  return [...parseAliases(searchName), trimmed].join(ALIAS_SEPARATOR);
};

export const removeAlias = (searchName: string | undefined, alias: string): string => {
  const key = cleanImportName(alias);
  return parseAliases(searchName)
    .filter((existing) => cleanImportName(existing) !== key)
    .join(ALIAS_SEPARATOR);
};

// Poids en kg lus dans un libellé (« seau 2.75 Kg », « pièce 150 G » → 0,15).
export const readWeightsInKg = (value: string | undefined): number[] => {
  const text = stripAccents(String(value || ''));
  const weights: number[] = [];
  for (const match of text.matchAll(/(\d+(?:[.,]\d+)?)\s*(kg|gr|g)(?![a-z0-9])/g)) {
    const amount = parseFloat(match[1].replace(',', '.'));
    if (!Number.isFinite(amount) || amount <= 0) continue;
    weights.push(Math.round((match[2] === 'kg' ? amount : amount / 1000) * 10000) / 10000);
  }
  return weights;
};
