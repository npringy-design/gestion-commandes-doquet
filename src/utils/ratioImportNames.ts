// =============================================================
// utils/ratioImportNames.ts
// Nettoyage et comparaison des libellés produits de l'import inventaire.
// Module pur (aucune dépendance) partagé par la lecture CSV et par le
// rapprochement automatique de Calcul vente ratio.
// =============================================================

import { NAME_MATCHING_KEYWORDS } from '../config/columnKeywords';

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

// Mots d'emballage et de format, sans valeur pour reconnaître un produit.
const GENERIC_WORDS = new Set([
  'bouteille', 'bouteilles', 'bte', 'btl', 'pet', 'vp', 'vc', 'vr', 'fut', 'canette',
  'pot', 'carton', 'cartons', 'colis', 'piece', 'pieces', 'sachet', 'sachets',
  'barquette', 'barquettes', 'seau', 'poche', 'boite', 'bac', 'sac', 'x', 'kg', 'g', 'l', 'cl',
]);

// Mots significatifs : sans grammage, mots vides ni mots d'emballage, sans doublon.
const significantWords = (value: string): string[] =>
  Array.from(new Set(getNameWords(value).filter((word) => !GENERIC_WORDS.has(word))));

// Mots du libellé + concaténations de mots voisins (« fuze tea » ~ « fuzetea »).
const wordBag = (words: string[]): Set<string> => {
  const bag = new Set(words);
  for (let i = 0; i < words.length - 1; i += 1) bag.add(words[i] + words[i + 1]);
  return bag;
};

// Tous les mots significatifs du nom le plus court figurent dans le plus long.
export const compareImportNames = (aliasName: string, candidateName: string): CandidateMatch => {
  const aliasWords = significantWords(aliasName);
  const candidateWords = significantWords(candidateName);
  if (aliasWords.length === 0 || candidateWords.length === 0) return 'none';

  const [shorter, longer] = aliasWords.length <= candidateWords.length
    ? [aliasWords, candidateWords]
    : [candidateWords, aliasWords];
  const longerBag = wordBag(longer);
  if (!shorter.every((word) => longerBag.has(word))) return 'none';

  return getNameGrammage(aliasName) === getNameGrammage(candidateName) ? 'same' : 'grammageDiffers';
};

// Marques : mots écrits en majuscules dans le libellé d'origine (GRANINI, TEISSEIRE).
const getBrandWords = (value: string): Set<string> => new Set(
  String(value || '')
    .split(/\s+/)
    .filter((token) => /^[A-ZÀ-Ý0-9'’-]{3,}$/.test(token) && /[A-ZÀ-Ý]/.test(token))
    .map(cleanImportName)
    .filter(Boolean),
);

export const MIN_SIMILARITY = 0.6;
export const MIN_SHARED_WORDS = 2;
const BRAND_BONUS = 0.5;

// Score de proposition pour une première liaison (0 = écarté). Nombre de mots
// significatifs communs, plus un bonus par marque commune. Un grammage connu des
// deux côtés et différent écarte le candidat ; un grammage absent d'un côté (ou
// une unité sans chiffre comme « PET L ») ne l'écarte pas. Ne déclenche jamais
// de liaison automatique.
const strictSimilarity = (aName: string, bName: string, ignoreGrammage: boolean): number => {
  const grammageA = getNameGrammage(aName);
  const grammageB = getNameGrammage(bName);
  if (!ignoreGrammage && grammageA && grammageB && grammageA !== grammageB) return 0;

  const a = significantWords(aName);
  const b = significantWords(bName);
  if (a.length === 0 || b.length === 0) return 0;

  const bagA = wordBag(a);
  const bagB = wordBag(b);
  const sharedFromA = a.filter((word) => bagB.has(word));
  const sharedFromB = b.filter((word) => bagA.has(word));
  const shared = sharedFromA.length >= sharedFromB.length ? sharedFromA : sharedFromB;

  if (shared.length < Math.min(MIN_SHARED_WORDS, a.length, b.length)) return 0;
  if (shared.length / Math.min(a.length, b.length) < MIN_SIMILARITY) return 0;

  const brands = new Set([...getBrandWords(aName), ...getBrandWords(bName)]);
  const brandBonus = shared.filter((word) => brands.has(word)).length * BRAND_BONUS;
  return shared.length + brandBonus;
};

// Mots de forme (src/config/columnKeywords.ts) : hors seuil, comme la marque.
const FORM_WORDS = new Set(NAME_MATCHING_KEYWORDS.formWords);

// Mots d'identification d'un libellé : mots significatifs sans mot de forme ni marque.
// Sans aucun mot restant, on garde tous les mots significatifs (nom entièrement en marque).
const coreWords = (value: string, brands: Set<string>): string[] => {
  const words = significantWords(value);
  const core = words.filter((word) => !FORM_WORDS.has(word) && !brands.has(word));
  return core.length > 0 ? core : words;
};

// Même seuil que strictSimilarity, calculé SANS les mots de forme ni la marque. Chiffres et
// pourcentages restent des mots. Une marque commune ajoute toujours son score.
const relaxedSimilarity = (aName: string, bName: string, ignoreGrammage: boolean): number => {
  const grammageA = getNameGrammage(aName);
  const grammageB = getNameGrammage(bName);
  if (!ignoreGrammage && grammageA && grammageB && grammageA !== grammageB) return 0;

  const brands = new Set([...getBrandWords(aName), ...getBrandWords(bName)]);
  const a = coreWords(aName, brands);
  const b = coreWords(bName, brands);
  if (a.length === 0 || b.length === 0) return 0;

  const bagA = wordBag(a);
  const bagB = wordBag(b);
  const sharedFromA = a.filter((word) => bagB.has(word));
  const sharedFromB = b.filter((word) => bagA.has(word));
  const shared = sharedFromA.length >= sharedFromB.length ? sharedFromA : sharedFromB;
  if (shared.length < Math.min(MIN_SHARED_WORDS, a.length, b.length)) return 0;
  if (shared.length / Math.min(a.length, b.length) < MIN_SIMILARITY) return 0;

  const wordsB = new Set(wordBag(significantWords(bName)));
  const sharedBrands = significantWords(aName).filter((word) => brands.has(word) && wordsB.has(word));
  return shared.length + sharedBrands.length * (1 + BRAND_BONUS);
};

export interface SimilarityOptions {
  // Repli réservé aux noms proches de l'import : si le calcul strict échoue, le calcul
  // sans mots de forme ni marque est tenté. Ne retire jamais une proposition du calcul strict.
  relaxed?: boolean;
  // Ne tient pas compte d'un grammage différent (sert à repérer l'unique candidat « grammage différent »).
  ignoreGrammage?: boolean;
}

export const getNameSimilarity = (
  aName: string,
  bName: string,
  options: SimilarityOptions = {},
): number => {
  const ignoreGrammage = options.ignoreGrammage === true;
  const strict = strictSimilarity(aName, bName, ignoreGrammage);
  if (strict > 0 || !options.relaxed) return strict;
  return relaxedSimilarity(aName, bName, ignoreGrammage);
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
